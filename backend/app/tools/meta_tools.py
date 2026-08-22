"""Metagame-aware tools — matchup profile and counter discovery.

These depend on the current threat model, which is seeded into the
``ToolContext`` per build/refine turn so the model never has to paste threat
sets itself.
"""
from __future__ import annotations

from app.engine.counters import analyze_candidate, build_counter_matrix, pool_set
from app.refs.store import RefStore
from app.tools.registry import register
from app.tools.sets import pokemon_from_set

SET_SCHEMA = {
    "type": "object",
    "properties": {
        "name": {"type": "string", "description": "Species display name."},
        "gender": {"type": "string", "enum": ["male", "female"]},
        "item": {"type": "string"},
        "ability": {"type": "string"},
        "nature": {"type": "string"},
        "evs": {
            "type": "object",
            "additionalProperties": {"type": "integer"},
            "description": "Level-50 EVs.",
        },
        "ivs": {"type": "object", "additionalProperties": {"type": "integer"}},
        "level": {"type": "integer"},
        "moves": {"type": "array", "items": {"type": "string"}},
        "is_mega": {"type": "boolean"},
    },
    "required": ["name"],
}


def _threat_pool(ctx) -> dict[str, object]:
    if ctx.threat_model is None:
        return {}
    return {
        t.set_frequency.pokemon.display_name: t.set_frequency.pokemon
        for t in ctx.threat_model.threats
    }


def _hp_of(store: RefStore, cand) -> int:
    from app.engine.damage import stat_value

    base = store.base_stats_for(cand)
    if not base:
        return 0
    return stat_value(cand, base.model_dump(by_alias=True), "hp", store)


@register(
    name="matchup_profile",
    description=(
        "Evaluate a candidate set against the current meta threats (or a chosen "
        "subset): for each threat, report the candidate's best move + damage/KO, "
        "the threat's best return damage + whether the candidate survives, and the "
        "speed relationship. Use this to judge how well a proposed set handles the "
        "metagame before finalizing it."
    ),
    parameters={
        "type": "object",
        "properties": {
            "candidate": SET_SCHEMA,
            "threats": {
                "type": "array",
                "items": {"type": "string"},
                "description": "Threat names to evaluate against (default: all meta threats).",
            },
        },
        "required": ["candidate"],
    },
)
def matchup_profile(ctx, args: dict) -> dict:
    store: RefStore = ctx.store
    cand = pokemon_from_set(args.get("candidate") or {}, store)
    if ctx.threat_model is None:
        return {"error": "no threat model in context"}
    pool = _threat_pool(ctx)
    names = [str(n) for n in (args.get("threats") or [])] or list(pool)
    results = []
    for name in names:
        threat_mon = pool.get(name)
        if threat_mon is None:
            results.append({"threat": name, "error": "not in the threat model"})
            continue
        threat_mon = pool_set(threat_mon)
        a = analyze_candidate(cand, threat_mon, store)
        best, threat_best = a["best"], a["threat_best"]
        results.append(
            {
                "threat": threat_mon.display_name,
                "best_move": a["best_move"],
                "damage": (
                    {"min_hp": best.best.min, "max_hp": best.best.max,
                     "effectiveness": best.effectiveness}
                    if best else None
                ),
                "ko": best.ko_text if best else "",
                "opponent_best_move": a["threat_best_move"],
                "opponent_damage": (
                    {"min_hp": threat_best.best.min, "max_hp": threat_best.best.max,
                     "effectiveness": threat_best.effectiveness}
                    if threat_best else None
                ),
                "candidate_hp": _hp_of(store, cand),
                "survives": a["survive"],
                "speed": a["speed_note"],
            }
        )
    return {"results": results}


@register(
    name="find_counters",
    description=(
        "Find the best legal counters for a given meta threat: Pokémon (with their "
        "default sets) that KO it and/or survive its return fire, ranked by KO / "
        "usage / survival / speed. Use this when brainstorming what beats a threat."
    ),
    parameters={
        "type": "object",
        "properties": {
            "threat": {"type": "string", "description": "Meta threat name."},
            "limit": {"type": "integer", "description": "Max counters (default 12)."},
        },
        "required": ["threat"],
    },
)
def find_counters(ctx, args: dict) -> dict:
    if ctx.threat_model is None:
        return {"error": "no threat model in context"}
    name = str(args.get("threat") or "").strip()
    threat = next(
        (t for t in ctx.threat_model.threats if t.set_frequency.pokemon.display_name == name),
        None,
    )
    if threat is None:
        return {"error": f"threat '{name}' not in the threat model"}
    from app.engine.roster import build_roster_pool

    pool = build_roster_pool()
    usage = {
        t.set_frequency.pokemon.display_name: t.set_frequency.usage_percent
        for t in ctx.threat_model.threats
    }
    matrix = build_counter_matrix([threat], pool, usage=usage)
    if not matrix.entries:
        return {"threat": name, "counters": []}
    entry = matrix.entries[0]
    limit = max(int(args.get("limit") or 12), 1)
    return {
        "threat": entry.threat_name,
        "counters": [
            {
                "pokemon": c.pokemon,
                "reasoning": c.reasoning,
                "ko_after": c.ko_after,
                "survives": c.survives,
                "calc_note": c.calc_note,
                "usage_percent": c.usage_percent,
            }
            for c in entry.counters[:limit]
        ],
    }