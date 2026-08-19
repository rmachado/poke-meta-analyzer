"""LLM team builder — synthesizes anti-meta teams seeded by the deterministic
counter matrix and threat model."""
from __future__ import annotations

import asyncio
import json
import logging
import time as _time
from functools import lru_cache
from pathlib import Path

from app.builders.base import TeamBuilder
from app.config import REFS_DIR, get_settings
from app.engine.legality import LegalValidator
from app.llm.openai_compat import get_llm_client
from app.models.domain import Pokemon, Team
from app.models.report import Matchup, ProposedTeam
from app.models.threat import CounterMatrix, ThreatModel
from app.refs.store import get_store

log = logging.getLogger("pma.builder")

MEGA_ITEMS = {
    "Floettite", "Staraptite", "Froslassite", "Scovillainite", "Excadrillite",
    "Glimmoraite", "Delphoxite", "Dragoniteite", "Raichunite X", "Raichunite Y",
    "Skarmorite", "Clefablite", "Meganiumite", "Feraligatrite", "Ampharosite",
    "Victreebelite", "Starmite", "Chimechite", "Drampite", "Crabominablite",
    "Falinkite", "Meowsticite", "Malamarite", "Barbaraclite", "Dragalgeite",
    "Hawluchite", "Greninite", "Pyroarite", "Chesnaughtite", "Emboarite",
    "Scolipedite", "Scraftite", "Eelektrossite", "Chandelurite", "Golurkite",
    "Charizardite X", "Charizardite Y", "Blaastoisinite", "Blastoisinite",
    "Beedrillite", "Pidgeotite", "Alakazite", "Mawilite", "Gengarite",
    "Kangaskhanite", "Pinsirite", "Gyaradosite", "Aerodactylite", "Slowbronite",
    "Steelixite", "Scizorite", "Heracronite", "Houndoominite", "Tyranitarite",
    "Sceptilite", "Blazikenite", "Swampertite", "Gardevoirite", "Sablenite",
    "Aggronite", "Medichamite", "Manectite", "Sharpedonite", "Cameruptite",
    "Altarianite", "Banettite", "Absolite", "Glalitite", "Metagrossite",
    "Lopunnite", "Garchompite", "Lucarionite", "Abomasite", "Galladite",
    "Audinite", "Venusaurite", "Diancite",
}

SYSTEM = """You are a top VGC (Pokémon Champions) team builder for Regulation M-B.
Rules of the format:
- Doubles, Level 50. No Terastallization, no Dynamax.
- Mega Evolution is allowed: at most ONE Pokémon per team holds a Mega Stone.
- Teams have exactly 6 Pokémon; no duplicate species across the 6.
- Only Pokémon available in Pokémon Champions may be used (roster provided).
- EV spreads are for Level 50: reasonable competitive spreads (e.g. 252/252/4
  or tuned spreads vs common benchmarks). Natures must be standard.
- Do NOT invent Pokémon, items, abilities, or moves that are not real.
- LEGALITY IS MANDATORY: use ONLY Pokémon from the AVAILABLE ROSTER below
  (copy names exactly, including the 'Mega X' form names), only real items,
  only real abilities, and only real moves that the chosen species can learn.
  Every generated team will be checked deterministically; illegal entries are
  rejected and the team is re-generated.
- Build ANTIMETA teams: they exist to beat the provided metagame, not mirror it.

Your output MUST be valid JSON matching this exact structure:
{
  "teams": [{
    "title": "Team name",
    "archetype_label": "e.g. Hard Trick Room / Rain Offense / Sand Balance",
    "pokemon": [ { "name": "...", "item": "...", "ability": "...",
                   "nature": "...", "evs": {"hp":0,"atk":0,"def":0,"spa":0,"spd":0,"spe":0},
                   "moves": ["m1","m2","m3","m4"] }, ... exactly 6 ... ],
    "how_to_pilot": "short paragraph on the gameplan and positioning",
    "suggested_leads": [ ["MonA","MonB"] ],
    "key_interactions": ["...","..."],
    "good_against": [ {"archetype": "name of a meta archetype/team",
                       "verdict": "favored|even|unfavored",
                       "reasoning": "why this team wins that matchup"} ],
    "weaknesses": ["...","..."]
  }]
}
Emit ONLY the JSON object, no markdown fences, no commentary.

CRITICAL OUTPUT DISCIPLINE: Keep the JSON tight and complete. Pilot guides 2-3
sentences max, reasoning one line, no filler. The output MUST fit well under
the token budget — never let verbose prose truncate the Pokemon data.
"""

_PLAYBOOK_PATH = Path(__file__).resolve().parent / "prompts" / "vgc_teambuilding_playbook.md"


def _load_playbook() -> str:
    if not _PLAYBOOK_PATH.exists():
        return ""
    text = _PLAYBOOK_PATH.read_text(encoding="utf-8")
    # strip YAML frontmatter if present
    if text.startswith("---"):
        end = text.find("\n---", 3)
        if end != -1:
            text = text[end + 4 :]
    return text.strip()


# The full playbook is ~8k tokens of system prompt on EVERY call — the dominant
# input cost and, with verbose reasoning output, what pushes responses past the
# output budget. Feed the LLM a condensed checklist that carries the method's
# intent without the prose; keep the full file for humans/reference.
def _load_playbook_condensed() -> str:
    full = _load_playbook()
    if not full:
        return ""
    return (
        "COMPETITIVE VGC TEAMBUILDING CHECKLIST (must satisfy every point):\n"
        "- Bring 4 of 6 per battle; build for doubles 4v4, not 6v6 singles.\n"
        "- Species clause (no dupes) and item clause (6 unique items). Level 50.\n"
        "- Every pick must have ARTICULABLE INTENT, not 'it's good'. Zero Island "
        "Pokémon (safely ignorable). Every Pokémon deals damage with >=1 move.\n"
        "- Core-first: one strong idea, then complementary offense (type / speed / "
        "priority / spread) + complementary defense + support (Tailwind/Trick "
        "Room/Fake Out/Follow Me). Add to STRENGTHEN the core, not over-counter one "
        "strategy. A 2-3 mon mode (e.g. Trick Room on a fast team) adds depth.\n"
        "- ~4 of 6 carry Protect (unless Choice/Assault Vest/bulky-support).\n"
        "- At least TWO forms of speed control; have a plan vs Trick Room and vs "
        "Tailwind.\n"
        "- Accuracy: don't go below ~90% without a fallback.\n"
        "- EV spread (Lv50): first 4 = +1, then +1 per 8. Invest in an ODD count "
        "of stats (3 or 5), never 2/4/6. Boost the stat highest after EVs; drop an "
        "unused attacking stat. Trick Room attackers min Speed. Max-max 252/252/4 "
        "is a good start. Nature must boost the most important stat.\n"
        "- Synergy over type-chart completion: cover the ACTUAL metagame threats "
        "listed, not the whole chart. Bulky offense is the most consistent pace.\n"
        "- Output each of the 6 fully specified: Name @ Item / Ability / Level 50 / "
        "EVs / Nature / moves (format below)."
    )


_PLAYBOOK = _load_playbook_condensed()


@lru_cache(maxsize=None)
def _build_system_prompt() -> str:
    base = SYSTEM
    if _PLAYBOOK:
        base += "\n\n# VGC TEAMBUILDING PLAYBOOK (follow this methodology)\n" + _PLAYBOOK
    return base


class LLMTeamBuilder(TeamBuilder):
    id = "llm"
    name = "LLM synthesis (seeded by counter matrix)"

    async def build(
        self,
        threat_model: ThreatModel,
        counter_matrix: CounterMatrix,
        request,
        progress=None,
        on_team=None,
    ) -> list[ProposedTeam]:
        llm = get_llm_client()
        validator = LegalValidator(request.regulation_id)
        base_prompt = self._build_prompt(threat_model, counter_matrix, request)
        need = request.num_teams
        max_iterations = 3
        log.info("building %s teams: %d threats, %d matrix entries, targets=%s",
                 need, len(threat_model.threats), len(counter_matrix.entries), request.targets)
        accepted: list[ProposedTeam] = []
        styles = list(request.targets or [])
        for iteration in range(1, max_iterations + 1):
            slots = (need - len(accepted)) if len(accepted) < need else len(styles)
            if slots == 0:
                break
            if progress:
                progress(f"LLM: building {slots} team(s) — round {iteration}/{max_iterations}…")
            t0 = _time.perf_counter()
            # one small LLM call PER team; process each result the moment it
            # lands so teams stream to the UI instead of waiting for the last one.
            tasks = {
                asyncio.ensure_future(
                    self._gen_one(llm, base_prompt, i, accepted, styles, iteration, max_iterations)
                )
                for i in range(slots)
            }
            seen = {t.title for t in accepted}
            for fut in asyncio.as_completed(tasks):
                raw_set = await fut
                ok, rejected, _ = self._enforce(raw_set.get("teams", []), validator, request)
                added = [t for t in ok if t.title not in seen]
                log.info("  round %d: +%d accepted, %d rejected | %s",
                         iteration, len(added), len(rejected), rejected[:2])
                for t in added:
                    seen.add(t.title)
                    accepted.append(t)
                    if on_team:
                        on_team(t.model_dump(mode="json"))
                    if progress:
                        progress(f"Team ready: {t.title}")
            log.info("LLM round %d: processed %d candidate sets in %.1fs",
                     iteration, len(tasks), _time.perf_counter() - t0)

            from app.engine.playstyle import uncovered_styles

            styles = uncovered_styles([t.team for t in accepted], request.targets or [])
            if progress and styles:
                progress(f"Still missing playstyles: {', '.join(styles)}")
            if not styles:
                break
        log.info("done: %d legal teams after %d iteration(s) (targets=%s)",
                 len(accepted), iteration, request.targets)
        return self._select_teams(accepted, request.targets or [], need)

    @staticmethod
    def _select_teams(
        accepted: list[ProposedTeam], targets: list[str], need: int
    ) -> list[ProposedTeam]:
        """Trim to ``need`` teams, preferring ones that cover requested playstyles."""
        from app.engine.playstyle import uncovered_styles

        if not targets:
            return accepted[:need]
        chosen: list[ProposedTeam] = []
        seen: set = set()
        for style in targets:
            for t in accepted:
                if t.title in seen:
                    continue
                if not uncovered_styles([t.team], [style]):
                    chosen.append(t)
                    seen.add(t.title)
                    break
        for t in accepted:
            if len(chosen) >= need:
                break
            if t.title not in seen:
                chosen.append(t)
                seen.add(t.title)
        return chosen[:need]

    async def _gen_one(
        self,
        llm,
        base_prompt: str,
        slot: int,
        accepted: list[ProposedTeam],
        styles: list[str],
        iteration: int,
        max_iterations: int,
    ) -> dict:
        lines = [base_prompt, ""]
        lines.append("# REQUEST")
        lines.append(
            f"Generate EXACTLY ONE anti-meta team (slot {slot + 1}) that beats the "
            "metagame above. Output the team as the JSON structure specified in "
            "the system prompt (a `teams` array with a single element)."
        )
        if styles:
            lines.append(
                "This team MUST mechanically include at least one of these requested "
                f"playstyles: {', '.join(styles)}. Do not break any of them: they are "
                "verified after generation."
            )
        if accepted:
            lines.append(
                "Do NOT reuse or mirror any of these already-accepted teams: "
                + ", ".join(t.title for t in accepted)
            )
            lines.append("Prefer a DIFFERENT composition (different weather/control/archetype).")
        lines.append(
            "Keep the JSON compact. Output ONLY the JSON, no markdown fences, "
            "no commentary. If you include reasoning/notes, keep them OUTSIDE the "
            "JSON fields' values and very brief — the JSON must be complete and "
            "valid above all."
        )
        user = "\n".join(lines)
        t0 = _time.perf_counter()
        data = await llm.complete(
            _build_system_prompt(),
            [{"role": "user", "content": user}],
            max_tokens=int(get_settings().llm_max_tokens),  # 8192 by default
        )
        log.info("  slot %d (iter %d/%d): LLM call %.1fs | raw teams=%d",
                 slot + 1, iteration, max_iterations, _time.perf_counter() - t0,
                 len(data.get("teams", [])))
        return data

    def _enforce(
        self,
        teams_raw: list[dict],
        validator: LegalValidator,
        request,
    ) -> tuple[list[ProposedTeam], list[str], str]:
        """Validate + repair LLM teams. Returns (good teams, rejected list, feedback)."""
        store = get_store()
        good: list[ProposedTeam] = []
        rejected: list[str] = []
        flagged: list[str] = []
        for raw in teams_raw[: request.num_teams * 2 + 4]:
            try:
                proposed = self._parse_team(raw, store)
            except Exception:  # pragma: no cover - defensive
                rejected.append(f"{raw.get('title', '?')}: malformed team data")
                continue
            changes = []
            for p in proposed.team.pokemon:
                changes += validator.repair_pokemon(p)
            structural = validator.team_issues(proposed.team)
            species_fail = any(ch.startswith("species illegal") for ch in changes)
            if structural or species_fail:
                rejected.append(f"{proposed.title}: {'; '.join(structural or changes)}")
                continue
            if changes:
                flagged.append(f"{proposed.title}: auto-fixed ({'; '.join(changes[:4])})")
            good.append(proposed)
        feedback = "\n".join(rejected + flagged)
        return good, rejected, feedback

    # ------------------------------------------------------------ prompt
    def _build_prompt(
        self,
        threat_model: ThreatModel,
        counter_matrix: CounterMatrix,
        request,
    ) -> str:
        store = get_store()
        lines = []
        lines.append("# TASK")
        lines.append(
            f"Build {request.num_teams} DIFFERENT anti-meta teams for Regulation "
            "M-B that beat the following metagame. Make each team a distinct "
            "composition (different weather/control/archetype) so together they "
            "cover the whole field, not just the #1 team."
        )
        if request.targets:
            lines.append(
                f"Preferred playstyles that MUST be genuinely present in at least one "
                f"team each (real mechanics, not just the label): {', '.join(request.targets)}"
            )
        if request.extra_instructions:
            lines.append(f"Extra instructions: {request.extra_instructions}")
        lines.append("")

        lines.append("# METAGAME TOP THREATS (with most common sets)")
        for t in threat_model.threats:
            s = t.set_frequency.pokemon
            lines.append(
                f"- {s.display_name}: item={s.item}, ability={s.ability}, "
                f"moves={', '.join(s.moves)} (used on {t.teams_used_on} teams)"
            )
        lines.append("")

        lines.append("# KEY ARCHETYPES TO BEAT")
        for a in threat_model.archetypes[:8]:
            lines.append(f"- {a.name} ({a.usage_count} teams)")
        lines.append("")

        lines.append("# DETERMINISTIC COUNTER MATRIX (calcs vs each threat)")
        lines.append(counter_matrix.as_prompt_context())
        lines.append("")

        lines.append("# AVAILABLE ROSTER (only these are legal)")
        roster = store.pokedex  # broad; plus champions roster
        champ_roster = REFS_DIR / "champions_roster.json"
        if champ_roster.exists():
            data = json.loads(champ_roster.read_text(encoding="utf-8"))
            base = ", ".join(r["name"] for r in data.get("available", []))
            megas = ", ".join(r["name"] for r in data.get("mega_forms", []))
            lines.append(f"Available (base forms): {base}")
            lines.append(f"Available (megas): {megas}")
        lines.append("")
        lines.append("# MEGA STONES (a team may carry at most one)")
        lines.append(", ".join(sorted(MEGA_ITEMS)))
        lines.append("")
        return "\n".join(lines)

    # ------------------------------------------------------------ parse
    def _parse_team(self, raw: dict, store) -> ProposedTeam:
        team = Team()
        for pk in raw.get("pokemon", []):
            name = pk.get("name", "").strip()
            display = name
            is_mega = display.lower().startswith("mega ")
            info = store.resolve_name(display)
            # if name is a mega but resolve returns base, keep mega marker
            p = Pokemon(
                name=display,
                id=(info or {}).get("id", ""),
                item=pk.get("item", "").strip(),
                ability=pk.get("ability", "").strip(),
                nature=pk.get("nature", "").strip(),
                evs={k: int(v) for k, v in (pk.get("evs") or {}).items()},
                ivs={},
                moves=[m.strip() for m in pk.get("moves", [])][:4],
                is_mega=is_mega,
            )
            # mark is_mega from item too
            if not p.is_mega and p.item in MEGA_ITEMS:
                p.is_mega = True
            team.pokemon.append(p)
            if info and not p.types:
                p.types = list(info.get("types", []))

        proposed = ProposedTeam(
            title=raw.get("title", "Untitled"),
            archetype_label=raw.get("archetype_label", ""),
            team=team,
            how_to_pilot=raw.get("how_to_pilot", ""),
            suggested_leads=[[a.strip() for a in lead]
                             for lead in raw.get("suggested_leads", [])],
            key_interactions=raw.get("key_interactions", []),
            good_against=[
                Matchup(
                    archetype=m.get("archetype", ""),
                    verdict=m.get("verdict", "even"),
                    reasoning=m.get("reasoning", ""),
                )
                for m in raw.get("good_against", [])
            ],
            weaknesses=raw.get("weaknesses", []),
        )
        if not proposed.title:
            proposed.title = f"Anti-meta team ({len(team.pokemon_names)} mons)"
        return proposed