"""LLM team builder — synthesizes anti-meta teams seeded by the deterministic
counter matrix and threat model."""
from __future__ import annotations

import json
import logging
import re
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
from app.tools import ToolContext, make_executor, tool_schemas

log = logging.getLogger("pma.builder")

MEGA_ITEMS = {
    "Floettite", "Staraptite", "Froslassite", "Scovillainite", "Excadrillite",
    "Glimmoraite", "Delphoxite", "Dragoniteite", "Raichunite X", "Raichunite Y",
    "Skarmorite", "Clefablite", "Meganiumite", "Feraligatrite", "Ampharosite",
    "Victreebelite", "Starmite", "Chimechite", "Drampite", "Crabominablite",
    "Falinkite", "Meowsticite", "Malamarite", "Barbaraclite", "Dragalgeite",
    "Hawluchite", "Greninite", "Pyroarite", "Chesnaughtite", "Emboarite",
    "Scolipedite", "Scraftite", "Eelektrossite", "Chandelurite", "Golurkite",
    "Charizardite X", "Charizardite Y", "Blastoisinite",
    "Beedrillite", "Pidgeotite", "Alakazite", "Mawilite", "Gengarite",
    "Kangaskhanite", "Pinsirite", "Gyaradosite", "Aerodactylite", "Slowbronite",
    "Steelixite", "Scizorite", "Heracronite", "Houndoominite", "Tyranitarite",
    "Sceptilite", "Blazikenite", "Swampertite", "Gardevoirite", "Sablenite",
    "Aggronite", "Medichamite", "Manectite", "Sharpedonite", "Cameruptite",
    "Altarianite", "Banettite", "Absolite", "Glalitite", "Metagrossite",
    "Lopunnite", "Garchompite", "Lucarionite", "Abomasite", "Galladite",
    "Audinite", "Venusaurite", "Diancite",
}

# JSON schema for the teams output — passed to the LLM client so endpoints that
# support structured output constrain the response; always combined with the
# deterministic LegalValidator gate downstream.
TEAMS_JSON_SCHEMA = {
    "type": "object",
    "properties": {
        "teams": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "title": {"type": "string"},
                    "archetype_label": {"type": "string"},
                    "pokemon": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "name": {"type": "string"},
                                "gender": {"type": "string"},
                                "item": {"type": "string"},
                                "ability": {"type": "string"},
                                "nature": {"type": "string"},
                                "evs": {
                                    "type": "object",
                                    "properties": {
                                        "hp": {"type": "integer"},
                                        "atk": {"type": "integer"},
                                        "def": {"type": "integer"},
                                        "spa": {"type": "integer"},
                                        "spd": {"type": "integer"},
                                        "spe": {"type": "integer"},
                                    },
                                    "additionalProperties": True,
                                },
                                "moves": {"type": "array", "items": {"type": "string"}},
                            },
                            "required": ["name", "moves"],
                        },
                    },
                    "how_to_pilot": {"type": "string"},
                    "suggested_leads": {"type": "array", "items": {"type": "array", "items": {"type": "string"}}},
                    "key_interactions": {"type": "array", "items": {"type": "string"}},
                    "good_against": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "archetype": {"type": "string"},
                                "verdict": {"type": "string"},
                                "reasoning": {"type": "string"},
                            },
                            "required": ["archetype"],
                        },
                    },
                    "weaknesses": {"type": "array", "items": {"type": "string"}},
                },
                "required": ["title", "pokemon"],
            },
        }
    },
    "required": ["teams"],
}

SYSTEM = """You are a top VGC (Pokémon Champions) team builder for Regulation __REGULATION_NAME__.
Rules of the format:
- Doubles, Level 50. No Terastallization, no Dynamax.
- Mega Evolution is allowed: at most ONE Mega may be active per battle, but your
  6-Pokémon team may carry any number of Mega Stones — you pick which one to
  Mega Evolve each battle.
- Teams have exactly 6 Pokémon; no duplicate species across the 6.
- Only Pokémon available in Pokémon Champions may be used (see the tools).
- EV spreads are for Level 50: reasonable competitive spreads (e.g. 252/252/4
  or tuned spreads vs common benchmarks). Natures must be standard.
- Do NOT invent Pokémon, items, abilities, or moves that are not real.

YOU HAVE DETERMINISTIC TOOLS — USE THEM, DO NOT RELY ON MEMORY:
- species_info: resolve a species to types/base stats/abilities/forms/Mega Stone.
  Confirm a Pokémon is legal before using it; find its selectable forms here.
- search_roster: discover legal species by type / speed / stats for a role.
- list_legal_moves: get a species' full legal movepool (never guess movepools).
- list_legal_abilities / list_legal_items: legal abilities / the Mega Stone.
- calc_damage / calc_stats / speed_tier / type_coverage / matchup_profile:
  compute and JUSTIFY EV spreads, KOs, survival, speed benchmarks and coverage.
- check_legality: validate the assembled team BEFORE finalizing; if it reports
  issues, fix them and re-check.

LEGALITY IS MANDATORY: only use Pokémon, moves, abilities and items that the
tools confirm as legal. Every generated team is checked deterministically;
illegal entries are rejected and the team is re-generated. Only use Pokémon
from the LEGAL ROSTER INDEX below (it lists names only — query species_info for
forms/abilities/mega stones). Copy names exactly, including 'Mega X' form names.

- FORMS: every selectable form of a listed species is legal (Rotom-Wash,
  Ninetales-Alola, Tauros-Paldea-*, …). To find a species' legal forms, call
  species_info on the base name; use the exact form name you want.
- GENDER: some species differ by gender (Basculegion, Meowstic). For those, set
  the 'gender' field: 'male' for physical Basculegion (112 Atk / 80 SpA) and
  'female' for special Basculegion (92 Atk / 100 SpA).
- MEGA ABILITIES: for a Mega, the 'ability' field must be the BASE (pre-Mega)
  form's ability, not the Mega's own — e.g. Mega Swampert is written with
  ability 'Torrent' ('Swift Swim' is only gained when it Mega Evolves). Call
  list_legal_abilities on the Mega to get the abilities to write.
- Build ANTIMETA teams: they exist to beat the provided metagame, not mirror it.

Your output MUST be valid JSON matching this exact structure:
{
  "teams": [{
    "title": "Team name",
    "archetype_label": "e.g. Hard Trick Room / Rain Offense / Sand Balance",
    "pokemon": [ { "name": "...", "gender": "male|female (only for Basculegion/Meowstic)",
                   "item": "...", "ability": "...",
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

SYSTEM_ROSTER = """You are a top VGC (Pokémon Champions) team builder for Regulation __REGULATION_NAME__.
Rules of the format:
- Doubles, Level 50. No Terastallization, no Dynamax.
- Mega Evolution is allowed: at most ONE Mega may be active per battle, but your
  6-Pokémon team may carry any number of Mega Stones — you pick which one to
  Mega Evolve each battle.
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
- FORMS: the roster lists species; every selectable form of a listed species is
  also legal. If the list shows a species with selectable forms (e.g. Rotom →
  Rotom-Wash / Rotom-Heat, Ninetales → Ninetales-Alola, Tauros →
  Tauros-Paldea-*), use the FORM name you actually want, exactly as given
  (e.g. 'Rotom-Wash', 'Ninetales-Alola', 'Tauros-Paldea-Aqua'). Never use a
  bare base form when a specific form is what you mean (bare 'Rotom' is almost
  never the right pick).
- GENDER: some species differ by gender (Basculegion, Meowstic). For those,
  set the 'gender' field: 'male' for physical Basculegion (112 Atk / 80 SpA)
  and 'female' for special Basculegion (92 Atk / 100 SpA). Pick the gender that
  matches the set you are building; omit it otherwise.
- MEGA ABILITIES: for a Mega, the 'ability' field must be the BASE (pre-Mega)
  form's ability, not the Mega's own — e.g. Mega Swampert is written with
  ability 'Torrent' (its pre-Mega ability); 'Swift Swim' is only gained when it
  Mega Evolves in battle and is NOT what you list. Same for Mega Charizard Y
  ('Blaze', not 'Drought'), Mega Gyarados ('Intimidate', not 'Mold Breaker').
- DO NOT rely on memory for which Pokémon are available: a species' legality
  changes between games and regulations, and many popular Pokémon (e.g.
  Amoonguss, Indeedee, Cresselia, Rillaboom) might NOT legal in the current format. Only
  use Pokémon from the AVAILABLE ROSTER above. If told a Pokémon is illegal
  look through the legal roster and pick a different one that fills the same role.
- DO NOT rely on memory for a species' movepool — movepools change between
  generations and many popular moves were removed or are unavailable this
  regulation. Only use moves that exist in THIS regulation's data. If told a
  move is illegal, replace it with one from the species' legal move list you are
  given.
- Build ANTIMETA teams: they exist to beat the provided metagame, not mirror it.

Your output MUST be valid JSON matching this exact structure:
{
  "teams": [{
    "title": "Team name",
    "archetype_label": "e.g. Hard Trick Room / Rain Offense / Sand Balance",
    "pokemon": [ { "name": "...", "gender": "male|female (only for Basculegion/Meowstic)",
                   "item": "...", "ability": "...",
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


@lru_cache(maxsize=None)
def _roster_forms() -> list[tuple[str, list[str]]]:
    """(base species, [selectable form names]) for every multi-form species."""
    store = get_store()
    data = json.loads((REFS_DIR / "champions_roster.json").read_text(encoding="utf-8"))
    base = [r["name"] for r in data.get("available", [])]
    forms = store.selectable_forms(base)
    return sorted(
        (r, [f["name"] for f in forms[norm]])
        for r, norm in ((r, re.sub(r"[^a-z0-9]+", "", r.lower())) for r in base)
        if norm in forms
    )


@lru_cache(maxsize=None)
def _roster_index() -> str:
    """Compact names-only legality anchor (forms/stats/abilities come from tools).

    Keeps a cheap comma-separated index so the model knows the legal field
    without hallucinating; everything else is fetched on demand via
    ``species_info`` / ``list_legal_*`` / ``search_roster``.
    """
    base, megas, _ = _roster_names()
    return (
        "# LEGAL ROSTER INDEX (names only — for forms, stats, abilities and "
        "movepools call the TOOLS: species_info / search_roster / list_legal_*).\n"
        "These are the ONLY legal Pokémon — do NOT invent or reuse others.\n"
        f"LEGAL base Pokémon: {', '.join(sorted(base))}\n"
        f"LEGAL Mega forms (write them as 'Mega X'): {', '.join(sorted(megas))}\n"
        "#Ignore every name NOT in the legal lists above. Pick only from those lists.\n"
    )


@lru_cache(maxsize=None)
def _roster_preamble() -> str:
    """Full legality preamble (roster + forms inlined) for the no-tools path.

    Used when tool calling is disabled/unavailable or falls back: the model then
    needs the whole roster in the prompt because it cannot query it.
    """
    base, megas, _ = _roster_names()
    base_list = ", ".join(sorted(base))
    mega_list = ", ".join(sorted(megas))
    forms = _roster_forms()
    forms_lines = "\n".join(
        f"  - {species} → {', '.join(names)}" for species, names in forms
    )
    forms_block = (
        "LEGAL forms of those species (each listed FORM is a legal pick; use the "
        "form name exactly, never the bare base when a form is what you mean):\n"
        f"{forms_lines}\n"
    ) if forms_lines else ""
    return (
        "# LEGALITY (non-negotiable). You MUST generate Pokémon, moves, items and "
        "abilities ONLY from the legal roster and real game data. "
        "These are the ONLY legal Pokémon — do NOT invent or reuse others.\n"
        f"LEGAL base Pokémon: {base_list}\n"
        f"{forms_block}"
        f"LEGAL Mega forms (write them as 'Mega X'): {mega_list}\n"
        "#Ignore every name NOT in the legal lists above. Pick only from those lists.\n"
    )


@lru_cache(maxsize=None)
def _build_system_prompt(regulation_id: str = "", roster: bool = False) -> str:
    reg_name = regulation_id.upper() or "M-B"
    preamble = _roster_preamble() if roster else _roster_index()
    system = SYSTEM_ROSTER if roster else SYSTEM
    return preamble + "\n\n" + system.replace(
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
        # Sequential generation with a hard attempt budget so diversity is
        # driven by an explicit "avoid these species" list fed to each new team,
        # while still bounding runtime when the model keeps failing/dedupping.
        max_attempts = max(need * 4, 10)
        log.info("building %s teams: %d threats, %d matrix entries, targets=%s",
                 need, len(threat_model.threats), len(counter_matrix.entries), request.targets)
        accepted: list[ProposedTeam] = []
        seen: set[tuple] = set()
        used_species: set[str] = set()
        attempt = 0
        while len(accepted) < need and attempt < max_attempts:
            attempt += 1
            if progress:
                progress(f"LLM: building team {len(accepted) + 1}/{need} (attempt {attempt}/{max_attempts})…")
            t0 = _time.perf_counter()
            before = len(accepted)
            try:
                team = await self._build_one(
                    llm, validator, base_prompt, need, repair_attempts,
                    used_species, progress, threat_model,
                )
            except Exception:
                # isolate a single failing generation (e.g. LLMError); refill the
                # slot on the next attempt instead of aborting the whole build
                log.exception("team build task failed; continuing")
                continue
            self._collect_single(team, accepted, seen, used_species, progress, on_team)
            log.info("attempt %d: +%d legal -> %d/%d in %.1fs",
                     attempt, len(accepted) - before, len(accepted), need,
                     _time.perf_counter() - t0)
        log.info("done: %d legal teams after %d attempt(s) (targets=%s)",
                 len(accepted), attempt, request.targets)
        return accepted[:need]

    def _collect_single(
        self,
        team,
        accepted: list[ProposedTeam],
        seen: set[tuple],
        used_species: set[str],
        progress,
        on_team,
    ) -> None:
        if team is None or team.title in {t.title for t in accepted}:
            return
        sig = self._team_signature(team.team)
        # reject near-duplicate compositions (same species with near-identical
        # sets), not just identical titles
        for other in accepted:
            if self._teams_are_duplicates(sig, self._team_signature(other.team)):
                log.info("  team: rejected as near-duplicate of %r", other.title)
                return
        seen.add(sig)
        accepted.append(team)
        used_species.update((p.name or p.id).strip().lower() for p in team.team.pokemon)
        if on_team:
            on_team(team.model_dump(mode="json"))
        if progress:
            progress(f"Team ready: {team.title}")

    async def _build_one(
        self,
        llm,
        validator: LegalValidator,
        base_prompt: str,
        total: int,
        repair_attempts: int,
        used_species: set[str],
        progress=None,
        threat_model=None,
    ) -> ProposedTeam | None:
        """Generate one team with a legality repair loop (fresh LLM feedback)."""
        store = get_store()
        regulation_id = validator.regulation_id
        last_reasons: list[str] = []
        proposed: ProposedTeam | None = None
        for attempt in range(repair_attempts + 1):
            data, used_tools = await self._gen_one(
                llm, base_prompt, total, last_reasons, regulation_id, used_species,
                threat_model,
            )
            raw_teams = data.get("teams", []) if isinstance(data, dict) else []
            if not raw_teams:
                log.info("  team: no team JSON (attempt %d)", attempt + 1)
                break
            raw = raw_teams[0]
            try:
                proposed = self._parse_team(raw, store)
            except Exception:  # pragma: no cover - defensive
                log.info("  team: malformed team (attempt %d)", attempt + 1)
                break
            issues = validator.legality_report(proposed.team)
            if not issues:
                return proposed
            log.info("  team: %d legality issue(s) | %s",
                     len(issues), issues[:3])
            if progress:
                progress(
                    f"Fixing {len(issues)} legality issue(s) "
                    f"(attempt {attempt + 1}/{repair_attempts + 1})..."
                )
            last_reasons = self._enrich_feedback(
                issues, proposed.team, validator,
                with_tools=used_tools,
            )
        if proposed is None:
            log.info("  team: no usable team across %d attempt(s)",
                     repair_attempts + 1)
            return None
        # exhausted repair attempts: fall back to in-place auto-fixing, then
        # require the team to be FULLY legal (species included) or drop it
        for p in proposed.team.pokemon:
            validator.repair_pokemon(p)
        if not validator.legality_report(proposed.team):
            log.info("  team: auto-fixed as fallback")
            return proposed
        log.info("  team: abandoned after %d repair attempts",
                 repair_attempts + 1)
        return None

    @staticmethod
    def _select_teams(accepted, targets, need):
        return accepted[:need]

    # ------------------------------------------------------------ diversity
    @staticmethod
    def _jaccard(a: set, b: set) -> float:
        if not a and not b:
            return 1.0
        inter = len(a & b)
        union = len(a | b)
        return inter / union if union else 0.0

    @classmethod
    def _team_signature(cls, team) -> tuple:
        """Order-independent composition signature for similarity checks.

        Per Pokémon: (species, ability, moves, item, EV fingerprint). Two teams
        with the same species but different sets must NOT be considered the
        same composition, so each dimension is kept distinct.
        """
        mons = []
        for p in team.pokemon:
            evs = tuple(sorted((k, v) for k, v in (p.evs or {}).items()))
            mons.append(
                (
                    (p.name or p.id).strip().lower(),
                    (p.ability or "").strip().lower(),
                    frozenset(m.strip().lower() for m in p.moves),
                    (p.item or "").strip().lower(),
                    evs,
                )
            )
        return tuple(sorted(mons))

    @classmethod
    def _pokemon_set_overlap(cls, a, b) -> float:
        scores = [
            1.0 if a[1] == b[1] else 0.0,  # ability
            cls._jaccard(a[2], b[2]),      # moves
            1.0 if a[3] == b[3] else 0.0,  # item
        ]
        eva, evb = set(a[4]), set(b[4])
        scores.append(len(eva & evb) / max(len(eva | evb), 1))  # evs
        return sum(scores) / len(scores)

    @classmethod
    def _teams_are_duplicates(cls, sig_a, sig_b) -> bool:
        """Whether two compositions are close enough to be considered the same.

        Two teams are duplicates only when they share at least 5 of 6 species
        AND those shared species run near-identical sets. Same species with
        meaningfully different sets is NOT the same composition (per the
        product requirement), so it is never rejected here.
        """
        da = {m[0]: m for m in sig_a}
        db = {m[0]: m for m in sig_b}
        shared = set(da) & set(db)
        if len(shared) < 5:
            return False
        set_sim = sum(cls._pokemon_set_overlap(da[n], db[n]) for n in shared) / len(shared)
        # Strict: any meaningful set difference (a changed item/ability, or a
        # move swap) drops a team below the threshold, so same-species teams
        # with different sets are never treated as duplicates.
        return set_sim >= 0.92

    def _enrich_feedback(
        self,
        issues: list[str],
        team,
        validator: LegalValidator,
        with_tools: bool = False,
    ) -> list[str]:
        """Enrich legality feedback with data-driven hints.

        Regulation-agnostic: everything is derived from current refs, never
        hardcoded, so it can't go stale. Two enrichments:
          - a rejected move -> append that species' LEGAL moves
          - a rejected Pokémon -> append the LEGAL roster and ask for a same-role
            replacement from among them

        When ``with_tools`` is True the model already has ``list_legal_moves`` /
        ``list_legal_abilities`` / ``list_legal_items`` to fetch exactly what it
        needs, so we return the bare issue list (much smaller prompt) instead of
        inlining legal lists.
        """
        if with_tools:
            return list(dict.fromkeys(issues))
        import re as _re

        out = list(issues)
        # species whose moves were rejected (from the report messages)
        flagged_species: set[str] = set()
        for e in issues:
            m = _re.search(r"is not a legal move for ([^.]+)\.", e)
            if m:
                flagged_species.add(m.group(1).strip().lower())
        # species whose ability was rejected
        flagged_ability_species: set[str] = set()
        for e in issues:
            m = _re.search(r"is not a legal ability for ([^.]+)\.", e)
            if m:
                flagged_ability_species.add(m.group(1).strip().lower())
        # species whose item was rejected
        flagged_item_species: set[str] = set()
        for e in issues:
            m = _re.search(r"^(.+?)'s item:", e)
            if m:
                flagged_item_species.add(m.group(1).strip().lower())
        species_rejected = False
        for p in team.pokemon:
            canonical = validator.species_legal(p)[1]
            base_key = canonical.lower()
            # --- move rejection -> legal moves for that species (only the one
            # flagged, not every member of the team)
            if base_key in flagged_species:
                legal = validator.store.learnset_moves(p)
                if legal:
                    names = sorted(
                        (validator.store.move(m) or {}).get("name", m) for m in legal
                    )
                    out.append(
                        f"Legal moves for {p.name or p.id}: {', '.join(names[:80])}"
                        + ("..." if len(names) > 80 else "")
                    )
            # --- ability rejection -> legal abilities for that species
            if base_key in flagged_ability_species:
                abilities = validator.store.abilities_for(p)
                if abilities:
                    out.append(
                        f"Legal abilities for {p.name or p.id}: {', '.join(sorted(set(abilities)))}"
                    )
            # --- item rejection -> legal item guidance (any real item; the
            # species' own Mega Stone if it has one)
            if base_key in flagged_item_species:
                stone = validator._stone_for(canonical)
                note = (
                    f"Legal held items for {p.name or p.id}: any real item"
                    + (f", or its Mega Stone '{stone}'" if stone else "")
                    + "."
                )
                out.append(note)
            # --- species rejection -> legal roster + role hint
            if not validator.species_legal(p)[0]:
                species_rejected = True
        if species_rejected:
            base = _roster_names()[0]
            megas = _roster_names()[1]
            base_list = ", ".join(sorted(base)) if base else "(no base forms)"
            mega_list = ", ".join(sorted(megas)) if megas else "(none)"
            forms_lines = "\n".join(
                f"  - {s} → {', '.join(ns)}" for s, ns in _roster_forms()
            )
            forms_block = (
                f"Legal forms of those species (use the form name exactly):\n{forms_lines}"
                if forms_lines else ""
            )
            out.append(
                "Legal roster to choose from — pick a replacement for any illegal "
                "Pokémon that fills the SAME ROLE (weather setter / redirector / "
                "Fake-Out pivot / TR setter / sweeper / speed control, etc.) from "
                "this list only.\n"
                f"Legal base Pokémon: {base_list}\n"
                f"{forms_block}\n"
                f"Legal Mega forms (write as 'Mega X'): {mega_list}"
            )
        # de-dupe while preserving order
        seen = set()
        deduped = []
        for e in out:
            if e not in seen:
                seen.add(e)
                deduped.append(e)
        return deduped

    async def _gen_one(
        self,
        llm,
        base_prompt: str,
        total: int,
        feedback: list[str] = (),
        regulation_id: str = "",
        used_species: set[str] | None = None,
        threat_model: ThreatModel | None = None,
    ) -> tuple[dict, bool]:
        """Generate one team response.

        Returns ``(data, used_tools)``. When tool calling is enabled AND the
        client supports it we drive ``complete_with_tools``; if that raises
        (e.g. the endpoint 500s on large tool conversations) we FALL BACK to a
        plain ``complete`` with the roster inlined so builds still succeed.
        """
        lines = [base_prompt, ""]
        lines.append("# REQUEST")
        lines.append(
            f"Generate EXACTLY ONE anti-meta team (of {total} total) that "
            "beats the metagame above. Output the team as the JSON structure "
            "specified in the system prompt (a `teams` array with a single element)."
        )
        if used_species:
            avoid = ", ".join(sorted(used_species))
            lines.append(
                "# DISTINCTNESS REQUIRED — the following species are already used "
                "by teams you generated earlier in this batch. Do NOT include any "
                "of them in this team so each team is a distinct composition:\n"
                f"Already used: {avoid}"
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
        settings = get_settings()
        convo = [{"role": "user", "content": user}]
        tools_active = settings.llm_tools_enabled and getattr(llm, "supports_tools", False)
        if tools_active:
            try:
                data = await llm.complete_with_tools(
                    _build_system_prompt(regulation_id),
                    convo,
                    tools=tool_schemas(),
                    tool_executor=make_executor(
                        ToolContext(regulation_id=regulation_id, threat_model=threat_model)
                    ),
                    max_tokens=int(settings.llm_max_tokens),
                    temperature=settings.llm_temperature,
                    json_schema=TEAMS_JSON_SCHEMA,
                    max_rounds=settings.llm_tool_rounds,
                    max_tool_calls=settings.llm_max_tool_calls,
                )
                log.info("  team: tools path OK (%.1fs)", _time.perf_counter() - t0)
                return data, True
            except Exception:
                # tool calling failed (endpoint error) — fall back to the
                # roster-inlined prompt path so the build still produces teams
                log.exception("  team: tool call failed; falling back to prompt-only")
                t0 = _time.perf_counter()
        data = await llm.complete(
            _build_system_prompt(regulation_id, roster=True),
            convo,
            max_tokens=int(settings.llm_max_tokens),
            temperature=settings.llm_temperature,
            json_schema=TEAMS_JSON_SCHEMA,
        )
        log.info("  team: prompt-only path (%.1fs)", _time.perf_counter() - t0)
        return data, False

    # ------------------------------------------------------------ prompt
    def _build_prompt(
        self,
        threat_model: ThreatModel,
        counter_matrix: CounterMatrix,
        request,
    ) -> str:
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

        lines.append(
            "# LEGALITY & CALCS: the legal roster is in the system prompt — do "
            "NOT rely on memory for legality or movepools. If tool calls are "
            "available, use them to verify every Pokémon/move/item/ability and to "
            "compute damage/speed/EV benchmarks before finalizing."
        )
        return "\n".join(lines)

    # ------------------------------------------------------------ parse
    def _parse_team(self, raw: dict, store) -> ProposedTeam:
        team = Team()
        for pk in raw.get("pokemon", []):
            name = pk.get("name", "").strip()
            display = name
            is_mega = display.lower().startswith("mega ")
            gender = (pk.get("gender") or "").strip().lower()
            if gender not in ("male", "female", "m", "f"):
                gender = ""
            gender = {"m": "male", "f": "female"}.get(gender, gender)
            info = store.resolve_name(display, gender or None)
            # if name is a mega but resolve returns base, keep mega marker
            p = Pokemon(
                name=display,
                gender=gender,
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