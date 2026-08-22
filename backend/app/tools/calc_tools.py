"""Calculation tools — damage, stats, speed tiers and type coverage.

Thin JSON wrappers over the deterministic engine so the LLM can compute EV
benchmarks, KO/survival checks and speed tiers instead of estimating.
"""
from __future__ import annotations

from app.engine.damage import calc_damage as _calc_damage
from app.engine.damage import stat_value
from app.engine.speed import base_speed, effective_speed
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


def _defender_hp(store: RefStore, defender) -> int:
    base = store.base_stats_for(defender)
    if not base:
        return 0
    return stat_value(defender, base.model_dump(by_alias=True), "hp", store)


@register(
    name="calc_damage",
    description=(
        "Compute the damage of a move from an attacker set onto a defender set "
        "(Level 50). Returns HP damage range, percent of the defender's HP, type "
        "effectiveness, and a KO label (OHKO/2HKO/''). Use this to verify KOs and "
        "tune EV spreads against specific threats."
    ),
    parameters={
        "type": "object",
        "properties": {
            "attacker": SET_SCHEMA,
            "defender": SET_SCHEMA,
            "move": {"type": "string", "description": "Move name to use."},
            "weather": {
                "type": "string",
                "enum": ["", "sun", "rain", "sand", "snow"],
                "description": "Active weather (default none).",
            },
            "critical": {"type": "boolean", "description": "Critical hit (default false)."},
            "spread": {"type": "boolean", "description": "Spread move targeting both foes (default false)."},
            "attacker_boost": {
                "type": "object",
                "additionalProperties": {"type": "integer"},
                "description": "Attacker stat stages, e.g. {\"atk\": 2} after Swords Dance.",
            },
            "defender_boost": {
                "type": "object",
                "additionalProperties": {"type": "integer"},
                "description": "Defender stat stages, e.g. {\"spd\": -1} after a drop.",
            },
        },
        "required": ["attacker", "defender", "move"],
    },
)
def calc_damage(ctx, args: dict) -> dict:
    store: RefStore = ctx.store
    attacker = pokemon_from_set(args.get("attacker") or {}, store)
    defender = pokemon_from_set(args.get("defender") or {}, store)
    move = str(args.get("move") or "").strip()
    if not move:
        return {"error": "move is required"}
    res = _calc_damage(
        attacker,
        defender,
        move,
        store,
        weather=str(args.get("weather") or ""),
        critical=bool(args.get("critical")),
        spread=bool(args.get("spread")),
        attacker_boost=args.get("attacker_boost"),
        defender_boost=args.get("defender_boost"),
    )
    if res is None:
        return {"error": f"cannot compute damage for move '{move}'"}
    hp = _defender_hp(store, defender)
    best = res.best
    return {
        "move": move,
        "min_hp": best.min,
        "max_hp": best.max,
        "min_pct": round(best.min / hp * 100, 1) if hp else 0.0,
        "max_pct": round(best.max / hp * 100, 1) if hp else 0.0,
        "defender_hp": hp,
        "effectiveness": res.effectiveness,
        "ko": res.ko_text,
        "note": res.note,
    }


@register(
    name="calc_stats",
    description=(
        "Compute the effective Level-50 stat line (HP/Atk/Def/SpA/SpD/Spe) for a "
        "set, including nature, EVs, IVs and stat-boosting items (Choice Band/Specs, "
        "Assault Vest). Use this when choosing natures and EV spreads."
    ),
    parameters={
        "type": "object",
        "properties": {"set": SET_SCHEMA},
        "required": ["set"],
    },
)
def calc_stats(ctx, args: dict) -> dict:
    store: RefStore = ctx.store
    p = pokemon_from_set(args.get("set") or {}, store)
    base = store.base_stats_for(p)
    if not base:
        return {"error": f"unknown species '{p.name}'"}
    base_d = base.model_dump(by_alias=True)
    return {
        "name": p.display_name,
        "stats": {
            k: int(stat_value(p, base_d, k, store))
            for k in ("hp", "atk", "def", "spa", "spd", "spe")
        },
    }


@register(
    name="speed_tier",
    description=(
        "Compute a set's effective Speed (weather/Tailwind/Trick Room/Scarf aware) "
        "and compare it against a list of opponent sets: outspeeds / ties / slower."
        "Use this to tune Speed EVs against meta benchmarks."
    ),
    parameters={
        "type": "object",
        "properties": {
            "set": SET_SCHEMA,
            "weather": {
                "type": "string",
                "enum": ["", "sun", "rain", "sand", "snow"],
            },
            "tailwind": {"type": "boolean"},
            "trick_room": {"type": "boolean"},
            "opponents": {
                "type": "array",
                "items": SET_SCHEMA,
                "description": "Opponent sets to compare Speed against.",
            },
        },
        "required": ["set"],
    },
)
def speed_tier(ctx, args: dict) -> dict:
    store: RefStore = ctx.store
    p = pokemon_from_set(args.get("set") or {}, store)
    eff = effective_speed(
        p,
        store,
        weather=str(args.get("weather") or ""),
        tailwind=bool(args.get("tailwind")),
        trick_room=bool(args.get("trick_room")),
    )
    if eff is None:
        return {"error": f"cannot compute speed for '{p.name}'"}
    out = {
        "name": p.display_name,
        "speed": eff["speed"],
        "tailwind": eff["tailwind"],
        "trick_room": eff["trick_room"],
        "comparisons": [],
    }
    for opp in (args.get("opponents") or []):
        op = pokemon_from_set(opp, store)
        sp = base_speed(op, store)
        if sp is None:
            continue
        rel = "outspeeds" if eff["speed"] > sp else ("ties" if eff["speed"] == sp else "slower")
        out["comparisons"].append(
            {"name": op.display_name, "speed": sp, "relation": rel, "margin": eff["speed"] - sp}
        )
    return out


@register(
    name="type_coverage",
    description=(
        "For a moveset vs a list of defenders (with their types), report each move's "
        "type effectiveness and each defender's best (most effective) move. Use this "
        "to check coverage against the metagame."
    ),
    parameters={
        "type": "object",
        "properties": {
            "moves": {"type": "array", "items": {"type": "string"}},
            "defenders": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "name": {"type": "string"},
                        "types": {"type": "array", "items": {"type": "string"}},
                    },
                    "required": ["name", "types"],
                },
            },
        },
        "required": ["moves", "defenders"],
    },
)
def type_coverage(ctx, args: dict) -> dict:
    store: RefStore = ctx.store
    moves = [str(m) for m in (args.get("moves") or [])]
    defenders = args.get("defenders") or []
    out = []
    for d in defenders:
        dname = str(d.get("name") or "")
        dtypes = [str(t).capitalize() for t in (d.get("types") or [])]
        rows = []
        for m in moves:
            entry = store.move(m)
            if not entry:
                continue
            mt = entry.get("type", "")
            eff = store.type_effectiveness(mt, dtypes)
            rows.append({"move": entry.get("name") or m, "effectiveness": eff})
        best = max(rows, key=lambda r: r["effectiveness"], default=None)
        out.append({"name": dname, "types": dtypes, "moves": rows, "best_move": best})
    return {"defenders": out}