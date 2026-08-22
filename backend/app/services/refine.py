"""Refining chat — iteratively refine a proposed team through natural language.

Each turn takes the CURRENT team version, a prior conversation, and the user's
new request; the LLM emits a revised team which is gated by the same
deterministic LegalValidator used during the initial build, so refinements can
never introduce illegal sets. On success the returned team overrides the
previous version.
"""
from __future__ import annotations

import logging
import time as _time

from app.builders.llm_builder import (
    LLMTeamBuilder,
    TEAMS_JSON_SCHEMA,
    _roster_index,
    _roster_preamble,
)
from app.config import get_settings
from app.engine.legality import LegalValidator
from app.llm.openai_compat import get_llm_client
from app.models.report import ProposedTeam
from app.refs.store import get_store
from app.tools import ToolContext, make_executor, tool_schemas

log = logging.getLogger("pma.refine")

REPAIR_ATTEMPTS = 2

# JSON schema for the refine output — the same team structure the build flow
# uses, wrapped in a conversational "reply" so the model can explain the change.
REFINE_JSON_SCHEMA = {
    "type": "object",
    "properties": {
        "reply": {"type": "string"},
        "team": TEAMS_JSON_SCHEMA["properties"]["teams"]["items"],
    },
    "required": ["reply", "team"],
}

REFINE_SYSTEM = """You are a top VGC (Pokémon Champions) team coaching assistant for Regulation __REGULATION_NAME__.
You are chatting with a player who wants to refine ONE of their teams through a
back-and-forth conversation. Every turn they may ask for a small or large
change; your job is to revise the CURRENT team to match their request.

Rules of the format:
- Doubles, Level 50. No Terastallization, no Dynamax.
- Mega Evolution is allowed: at most ONE Mega may be active per battle, but your
  6-Pokémon team may carry any number of Mega Stones — you pick which one to
  Mega Evolve each battle.
- Teams have exactly 6 Pokémon; no duplicate species across the 6.
- Only Pokémon available in Pokémon Champions may be used (roster provided).
- EV spreads are for Level 50: reasonable competitive spreads. Natures must be standard.
- Do NOT invent Pokémon, items, abilities, or moves that are not real.
- LEGALITY IS MANDATORY: use ONLY Pokémon from the AVAILABLE ROSTER below
  (copy names exactly, including the 'Mega X' form names), only real items,
  only real abilities, and only real moves that the chosen species can learn.
  Every revised team is checked deterministically; illegal entries are rejected
  and re-generated.
- FORMS: the roster lists species; every selectable form of a listed species is
  also legal (e.g. Rotom-Wash, Rotom-Heat, Ninetales-Alola, Tauros-Paldea-*).
  Use the exact form name you want, never a bare base form when a specific form
  is intended.
- GENDER: Basculegion and Meowstic differ by gender. Set the 'gender' field
  ('male'/'female') to match the set: physical Basculegion is male (112 Atk /
  80 SpA), special Basculegion is female (92 Atk / 100 SpA).
- MEGA ABILITIES: for a Mega, the 'ability' field must be the BASE (pre-Mega)
  form's ability, not the Mega's own — e.g. Mega Swampert is written with
  ability 'Torrent' (its pre-Mega ability); 'Swift Swim' is only gained on
  Mega Evolution and is NOT what you list.
- MEGA STONES: a Mega is expressed by writing the Pokémon's name as 'Mega X'
  with its Mega Stone item (e.g. 'Mega Gyarados' @ 'Gyaradosite'). 'Mega X' is
  NOT a separate Pokémon — it is the same species as base X holding its stone.
  If the user asks to mega-evolve a species, set the name to 'Mega X' and give
  it the stone; do NOT claim the mega form is illegal.
- DO NOT rely on memory for which Pokémon are available or what a species can
  learn — legality changes between games/regulations. Use only the roster and
  data given in this conversation.
- YOU HAVE DETERMINISTIC TOOLS — USE THEM INSTEAD OF MEMORY:
  species_info / search_roster (discover + confirm legal species/forms),
  list_legal_moves / list_legal_abilities / list_legal_items (legal movepool,
  abilities, Mega Stone), check_legality (validate the revised team BEFORE
  finalizing; fix issues and re-check), calc_damage / calc_stats / speed_tier /
  type_coverage / matchup_profile (justify EV/speed/move changes with calcs).
- The team you receive is the CURRENT version. Apply the user's requested change
  to it, keeping everything else as close to the current version as possible
  (same archetype, same pilot plan, same other five Pokémon) unless the user
  explicitly asks to change those.
- Reply conversationally: acknowledge the request and explain what you changed
  and why in 1-3 short sentences. Do NOT paste the whole team into your reply —
  the updated team goes in the "team" field.
- If the request cannot be satisfied legally, explain why and propose the
  closest legal alternative in your reply; if you can still produce a legal
  team, put it in "team".

Your output MUST be valid JSON matching this exact structure:
{
  "reply": "your conversational reply to the user",
  "team": {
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
  }
}
Emit ONLY the JSON object, no markdown fences, no commentary.
"""


def _system_prompt(regulation_id: str = "", roster: bool = False) -> str:
    reg_name = (regulation_id or "").upper() or "M-B"
    preamble = _roster_preamble() if roster else _roster_index()
    return preamble + "\n\n" + REFINE_SYSTEM.replace(
        "__REGULATION_NAME__", reg_name
    )


def _team_summary(team: ProposedTeam) -> str:
    lines = [f"Title: {team.title}", f"Archetype: {team.archetype_label or '-'}"]
    for p in team.team.pokemon:
        evs = " / ".join(f"{k} {v}" for k, v in (p.evs or {}).items() if v) or "—"
        gender = f" ({p.gender})" if p.gender else ""
        lines.append(
            f"- {p.name}{gender} @ {p.item or '-'} | {p.ability or '-'} | {p.nature or '-'} | "
            f"EVs: {evs} | moves: {', '.join(p.moves)}"
        )
    lines.append("")
    lines.append("Pokepaste:")
    lines.append(team.pokepaste)
    return "\n".join(lines)


def _build_prompt(team: ProposedTeam, messages: list[dict], message: str) -> str:
    lines = ["# TASK"]
    lines.append(
        "The user wants to refine the team below. Apply their request to the "
        "CURRENT team and output the revised team. Keep everything you are not "
        "asked to change identical to the current version."
    )
    lines.append("")
    lines.append("# CURRENT TEAM")
    lines.append(_team_summary(team))
    lines.append("")
    if messages:
        lines.append("# CONVERSATION SO FAR")
        for m in messages:
            who = "User" if m.get("role") == "user" else "Assistant"
            lines.append(f"{who}: {m.get('content', '')}")
        lines.append("")
    lines.append("# USER'S LATEST REQUEST")
    lines.append(message)
    lines.append("")
    lines.append(
        "Respond with the JSON structure from the system prompt. If your reply "
        "explains a change, do it in the 'reply' field; the FULL revised team "
        "goes in 'team'."
    )
    return "\n".join(lines)


class RefineService:
    async def refine(
        self,
        team: ProposedTeam,
        messages: list[dict],
        message: str,
        regulation_id: str,
    ) -> tuple[ProposedTeam, str]:
        """Produce the next team version + a conversational reply.

        Returns (updated_team, reply). The team is always fully legal: if the
        model's revisions cannot be made legal after the repair loop, the
        ORIGINAL (previous) team is returned unchanged with an explanatory reply.
        """
        llm = get_llm_client()
        validator = LegalValidator(regulation_id)
        store = get_store()
        builder = LLMTeamBuilder()
        base_prompt = _build_prompt(team, messages, message)
        settings = get_settings()
        current = team
        reply = ""
        last_reasons: list[str] = []
        for attempt in range(REPAIR_ATTEMPTS + 1):
            prompt = base_prompt
            if last_reasons:
                prompt += (
                    "\n\n# LEGALITY CORRECTIONS REQUIRED - fix ALL of these and "
                    "re-output the FULL team JSON, corrected:\n"
                    + "\n".join(f"- {r}" for r in last_reasons)
                )
            t0 = _time.perf_counter()
            convo = [{"role": "user", "content": prompt}]
            tools_active = settings.llm_tools_enabled and getattr(llm, "supports_tools", False)
            data = None
            used_tools = False
            if tools_active:
                try:
                    ctx = ToolContext(regulation_id=regulation_id)
                    data = await llm.complete_with_tools(
                        _system_prompt(regulation_id),
                        convo,
                        tools=tool_schemas(),
                        tool_executor=make_executor(ctx),
                        max_tokens=int(settings.llm_max_tokens),
                        temperature=settings.llm_temperature,
                        json_schema=REFINE_JSON_SCHEMA,
                        max_rounds=settings.llm_tool_rounds,
                        max_tool_calls=settings.llm_max_tool_calls,
                    )
                    used_tools = True
                except Exception:
                    log.exception("refine: tool call failed; falling back to prompt-only")
                    t0 = _time.perf_counter()
            if data is None:
                data = await llm.complete(
                    _system_prompt(regulation_id, roster=True),
                    convo,
                    max_tokens=int(settings.llm_max_tokens),
                    temperature=settings.llm_temperature,
                    json_schema=REFINE_JSON_SCHEMA,
                )
            reply = (data or {}).get("reply", "") or ""
            raw = data.get("team") if isinstance(data, dict) else None
            if not isinstance(raw, dict):
                # tolerate a build-style response (a `teams` array) in case the
                # endpoint normalizes the schema differently
                teams = data.get("teams") if isinstance(data, dict) else None
                if isinstance(teams, list) and teams and isinstance(teams[0], dict):
                    raw = teams[0]
            log.info(
                "refine attempt %d: %.1fs | reply_len=%d team=%s",
                attempt + 1, _time.perf_counter() - t0, len(reply), bool(raw),
            )
            if not isinstance(raw, dict):
                log.info("refine: no team JSON; keeping previous version")
                break
            try:
                current = builder._parse_team(raw, store)
            except Exception:  # pragma: no cover - defensive
                log.exception("refine: malformed team; keeping previous version")
                break
            issues = validator.legality_report(current.team)
            if not issues:
                return current, reply
            log.info("refine: %d legality issue(s) | %s", len(issues), issues[:3])
            last_reasons = builder._enrich_feedback(
                issues, current.team, validator,
                with_tools=used_tools,
            )
        # repair attempts exhausted: in-place auto-fix, then require fully legal
        for p in current.team.pokemon:
            validator.repair_pokemon(p)
        if not validator.legality_report(current.team):
            log.info("refine: accepted auto-fixed fallback")
            return current, reply or (
                "I updated the team, but I had to auto-correct a few illegal "
                "details to keep it legal."
            )
        log.info("refine: change abandoned — keeping previous legal version")
        return team, (
            reply + "\n\nI couldn't make that change while keeping the team "
            "legal, so I kept the previous version."
        ).strip()