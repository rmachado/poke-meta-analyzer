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

SYSTEM = """You are a top VGC (Pokémon Champions) team builder for Regulation __REGULATION_NAME__.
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


_PLAYBOOK = _load_playbook()


@lru_cache(maxsize=None)
def _roster_names() -> tuple[list[str], list[str], set]:
    """Load the Champions roster: (base names, mega names, all-lowercase set)."""
    data = json.loads((REFS_DIR / "champions_roster.json").read_text(encoding="utf-8"))
    base = [r["name"] for r in data.get("available", [])]
    megas = [r["name"] for r in data.get("mega_forms", [])]
    alllower = {n.lower() for n in base} | {m.lower() for m in megas}
    return base, megas, alllower


# Classic-but-often-ILLEGAL VGC mons that the teambuilding playbook references as
# good meta picks but which are not in the active regulation's roster. Telling
# the LLM these are off-limits up front stops it reaching for them.
_ILLEGAL_COMMON = [
    "Amoonguss", "Cresselia", "Rillaboom", "Indeedee", "Indeedee-F",
    "Porygon2", "Porygon-Z", "Dusclops", "Urshifu", "Urshifu-Rapid-Strike",
    "Urshifu-Single-Strike", "Landorus-Therian", "Iron Hands",
    "Iron Bundle", "Baxcalibur", "Ogerpon", "Regieleki", "Calyrex",
    "Calyrex-Shadow", "Calyrex-Ice", "Zacian", "Zamazenta", "Eternatus",
    "Xerneas", "Yveltal", "Kyogre", "Groudon", "Rayquaza", "Dialga",
    "Palkia", "Giratina", "Mewtwo", "Mew", "Arceus", "Lugia", "Ho-Oh",
    "Celebi", "Solgaleo", "Lunala", "Necrozma", "Koraidon", "Miraidon",
    "Terapagos", "Zygarde", "Glastrier", "Spectrier", "Raging Bolt",
    "Gouging Fire", "Iron Crown",
]

# Common illegal picks -> a LEGAL roster mon that fills the same role. The model
# has strong priors for these banned archetypes, so give it a legal substitute
# to reach for instead of listing only an abstract roster. All values are legal.
_LEGAL_SUBSTITUTES = {
    "Amoonguss": "Sinistcha (redirection/Rage Powder + healing) or Araquanid or Toxapex",
    "Indeedee": "Farigiraf (Armor Tail + Follow Me/redirect) or Hatterene",
    "Indeedee-F": "Farigiraf (Armor Tail + redirect) or Hatterene",
    "Cresselia": "Milotic or Farigiraf or Reuniclus or Slowbro (bulky support/TR)",
    "Rillaboom": "Milotic or Azumarill or Scovillain (Grass attacker) or Flapple",
    "Porygon2": "Reuniclus (bulky TR + Regenerator) or Milotic",
    "Porygon-Z": "Gengar or Reuniclus or Sylveon (special attacker)",
    "Dusclops": "Farigiraf (TR setter) or Reuniclus or Slowbro (TR)",
    "Urshifu": "Staraptor or Sneasler or Conkeldurr (Fighting attacker)",
    "Incineroar": "Incineroar is LEGAL - keep it",
    "Toxapex": "Toxapex is LEGAL - keep it",
    "Ferrothorn": "Archaludon or Scizor or Corviknight or Aegislash (Steel)",
    "Landorus-Therian": "Garchomp or Gliscor or Glimmora (Ground attacker)",
    "Zacian": "Kingambit (Steel attacker)",
    "Xerneas": "Floette or Sylveon or Primarina (Fairy attacker)",
    "Calyrex-Shadow": "Gengar or Dragapult or Chandelure (Ghost attacker)",
}


@lru_cache(maxsize=None)
def _build_system_prompt(regulation_id: str = "") -> str:
    reg_name = regulation_id.upper() or "M-B"
    base, megas, alllower = _roster_names()
    base_list = ", ".join(sorted(base))
    mega_list = ", ".join(sorted(megas))
    preamble = (
        "# LEGALITY (non-negotiable). You MUST generate Pokémon, moves, items and "
        f"abilities ONLY from this Regulation {reg_name} roster and real game data. "
        "These are the ONLY legal Pokémon — do NOT invent or reuse others.\n"
        f"LEGAL base Pokémon: {base_list}\n"
        f"LEGAL Mega forms (write them as 'Mega X'): {mega_list}\n"
        "# IMPORTANT: the teambuilding methodology below mentions many meta Pokémon "
        "that are NOT legal in this regulation (e.g. Amoonguss, Cresselia, Rillaboom, "
        "Indeedee, Porygon2, Dusclops, Urshifu, restricted legendaries). Ignore every "
        "name NOT in the two legal lists above. Pick only from those lists.\n"
        "Illegal examples to NEVER use: "
        + ", ".join(_ILLEGAL_COMMON)
        + "\n"
        "# If you were thinking of one of these common-but-illegal roles, use the "
        "LEGAL substitute instead:\n"
        + "\n".join(
            f"- {k} -> {v}" for k, v in _LEGAL_SUBSTITUTES.items() if "is LEGAL" not in v
        )
        + "\n\n"
    )
    return preamble + SYSTEM.replace(
        "__REGULATION_NAME__", reg_name
    ) + (
        "\n\n# VGC TEAMBUILDING PLAYBOOK (follow this methodology, but remember: "
        "only LEGAL roster Pokémon above)\n"
        + _PLAYBOOK
    )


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
        repair_attempts = 2
        log.info("building %s teams: %d threats, %d matrix entries, targets=%s",
                 need, len(threat_model.threats), len(counter_matrix.entries), request.targets)
        if progress:
            progress(f"LLM: building {need} team(s)...")
        t0 = _time.perf_counter()
        # one small LLM call PER team, all in parallel; each team is validated and
        # if it fails legality, the concrete problems are fed BACK to the LLM to
        # correct (repair loop) before we fall back to auto-fixing.
        tasks = {
            asyncio.ensure_future(
                self._build_one(llm, validator, base_prompt, i, need, repair_attempts, progress)
            )
            for i in range(need)
        }
        accepted: list[ProposedTeam] = []
        seen: set[str] = set()
        for fut in asyncio.as_completed(tasks):
            team = await fut
            if team is None or team.title in seen:
                continue
            seen.add(team.title)
            accepted.append(team)
            if on_team:
                on_team(team.model_dump(mode="json"))
            if progress:
                progress(f"Team ready: {team.title}")
        log.info("LLM round processed %d slots in %.1fs -> %d legal teams",
                 len(tasks), _time.perf_counter() - t0, len(accepted))
        return accepted[:need]

    @staticmethod
    def _species_in(issue: str) -> str:
        """Extract a bare species name from a legality issue string ('' if none)."""
        import re as _re

        m = _re.search(r"'([^']+)'", issue)
        return m.group(1) if m else ""

    async def _build_one(
        self,
        llm,
        validator: LegalValidator,
        base_prompt: str,
        slot: int,
        total: int,
        repair_attempts: int,
        progress=None,
    ) -> ProposedTeam | None:
        """Generate one team with a legality repair loop (fresh LLM feedback)."""
        store = get_store()
        regulation_id = validator.regulation_id
        last_reasons: list[str] = []
        for attempt in range(repair_attempts + 1):
            data = await self._gen_one(llm, base_prompt, slot, total, last_reasons, regulation_id)
            raw_teams = data.get("teams", [])
            if not raw_teams:
                log.info("  slot %d/%d: no team JSON (attempt %d)",
                         slot + 1, total, attempt + 1)
                break
            raw = raw_teams[0]
            try:
                proposed = self._parse_team(raw, store)
            except Exception:  # pragma: no cover - defensive
                log.info("  slot %d/%d: malformed team (attempt %d)",
                         slot + 1, total, attempt + 1)
                break
            issues = validator.legality_report(proposed.team)
            if not issues:
                return proposed
            log.info("  slot %d/%d: %d legality issue(s) | %s",
                     slot + 1, total, len(issues), issues[:3])
            if progress:
                progress(
                    f"Team {slot + 1}: fixing {len(issues)} legality issue(s) "
                    f"(attempt {attempt + 1}/{repair_attempts + 1})..."
                )
            # append a legal-substitute hint for any named illegal species
            last_reasons = []
            for e in issues:
                hit = self._species_in(e)
                if hit in _LEGAL_SUBSTITUTES:
                    e = f"{e} -> instead use {_LEGAL_SUBSTITUTES[hit]}"
                last_reasons.append(e)
        # exhausted repair attempts: fall back to in-place auto-fixing, then
        # require the team to be FULLY legal (species included) or drop it
        for p in proposed.team.pokemon:
            validator.repair_pokemon(p)
        if not validator.legality_report(proposed.team):
            log.info("  slot %d/%d: auto-fixed as fallback", slot + 1, total)
            return proposed
        log.info("  slot %d/%d: abandoned after %d repair attempts",
                 slot + 1, total, repair_attempts + 1)
        return None

    @staticmethod
    def _select_teams(accepted, targets, need):
        return accepted[:need]

    async def _gen_one(
        self,
        llm,
        base_prompt: str,
        slot: int,
        total: int,
        feedback: list[str] = (),
        regulation_id: str = "",
    ) -> dict:
        lines = [base_prompt, ""]
        lines.append("# REQUEST")
        lines.append(
            f"Generate EXACTLY ONE anti-meta team (slot {slot + 1} of {total}) that "
            "beats the metagame above. Output the team as the JSON structure "
            "specified in the system prompt (a `teams` array with a single element)."
        )
        if feedback:
            lines.append(
                "# LEGALITY CORRECTIONS REQUIRED - fix ALL of these and re-output "
                "the FULL team JSON, corrected:\n" + "\n".join(f"- {r}" for r in feedback)
            )
        lines.append(
            "Keep the JSON compact. Output ONLY the JSON, no markdown fences, "
            "no commentary. If you include reasoning/notes, keep them OUTSIDE the "
            "JSON fields' values and very brief — the JSON must be complete and "
            "valid above all."
        )
        user = "\n".join(lines)
        t0 = _time.perf_counter()
        data = await llm.complete(
            _build_system_prompt(regulation_id),
            [{"role": "user", "content": user}],
            max_tokens=int(get_settings().llm_max_tokens),  # 8192 by default
        )
        log.info("  slot %d/%d: LLM call %.1fs | raw teams=%d | feedback=%d",
                 slot + 1, total, _time.perf_counter() - t0,
                 len(data.get("teams", [])), len(feedback))
        return data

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
        reg_name = (request.regulation_id or "").upper()
        lines.append(
            f"Build {request.num_teams} DIFFERENT anti-meta teams for Regulation "
            f"{reg_name} that beat the following metagame. Make each team a distinct "
            "composition (different weather/control/archetype) so together they "
            "cover the whole field, not just the #1 team."
        )
        if request.targets:
            lines.append(
                f"Preferred playstyles (prefer these when practical): {', '.join(request.targets)}"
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