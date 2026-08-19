"""LLM team builder — synthesizes anti-meta teams seeded by the deterministic
counter matrix and threat model."""
from __future__ import annotations

import json
import logging
import time as _time
from functools import lru_cache
from pathlib import Path

from app.builders.base import TeamBuilder
from app.config import REFS_DIR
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
Emit ONLY the JSON object, no markdown fences, no commentary."""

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


_PLAYBOOK = _load_playbook()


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
    ) -> list[ProposedTeam]:
        llm = get_llm_client()
        validator = LegalValidator(request.regulation_id)
        base_prompt = self._build_prompt(threat_model, counter_matrix, request)
        log.info("building %s teams: %d threats, %d matrix entries, targets=%s",
                 request.num_teams, len(threat_model.threats), len(counter_matrix.entries), request.targets)
        attempts = 0
        max_attempts = 3
        feedback = ""
        accepted: list[ProposedTeam] = []
        while attempts < max_attempts:
            attempts += 1
            user = base_prompt
            if feedback:
                user += "\n\n# PREVIOUS REJECTIONS — fix these and do not repeat them\n" + feedback
            t0 = _time.perf_counter()
            if progress:
                progress(f"LLM: generating teams (attempt {attempts}/{max_attempts})…")
            data = await llm.complete(_build_system_prompt(), [{"role": "user", "content": user}])
            dt = _time.perf_counter() - t0
            teams_raw = data.get("teams", [])
            log.info("LLM round %d: %d raw teams in %.1fs (prompt %d chars)",
                     attempts, len(teams_raw), dt, len(user))
            t1 = _time.perf_counter()
            ok, rejected, feedback = self._enforce(teams_raw, validator, request)
            log.info("validation round %d: %d accepted, %d rejected (%.1fs)",
                     attempts, len(ok), len(rejected), _time.perf_counter() - t1)
            seen = {t.title for t in accepted}
            accepted += [t for t in ok if t.title not in seen]

            # requested playstyles must be mechanically present in at least one team
            from app.engine.playstyle import uncovered_styles

            missing = uncovered_styles([t.team for t in accepted], request.targets)
            if missing:
                feedback += (  # noqa: PLW2901
                    "\n- Playstyle coverage: the following requested playstyles are "
                    f"NOT actually present in any generated team: {', '.join(missing)}. "
                    "Add/rework at least one team that genuinely uses each mechanic "
                    "(e.g. Drizzle + Swift Swim for rain, Trick Room + slow mons, "
                    "Sand Stream for sand, Reflect/Light Screen for screens)."
                )
                log.info("playstyles missing: %s", missing)
                if progress:
                    progress(f"Missing requested playstyles: {', '.join(missing)}")
            if (not rejected and not missing) or attempts >= max_attempts:
                break
            if progress and rejected:
                progress(f"Auto-fixes applied; regenerating {len(rejected)} illegal team(s): {rejected}")
        log.info("done: %d legal teams after %d round(s)", len(accepted), attempts)
        return accepted[: request.num_teams]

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