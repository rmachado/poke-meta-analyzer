"""Discovery / validation tools — the model fetches legal data on demand
instead of the full roster/movepools being inlined into the prompt."""
from __future__ import annotations

import json

from app.config import REFS_DIR
from app.models.domain import Team
from app.refs.pikalytics_usage import usage_moves
from app.refs.store import RefStore
from app.tools.registry import register
from app.tools.sets import pokemon_from_set

SET_SCHEMA = {
    "type": "object",
    "properties": {
        "name": {
            "type": "string",
            "description": "Species display name, e.g. 'Gyarados', 'Mega Gyarados', 'Rotom-Wash'.",
        },
        "gender": {
            "type": "string",
            "enum": ["male", "female"],
            "description": "Required only for Basculegion / Meowstic.",
        },
        "item": {"type": "string", "description": "Held item."},
        "ability": {
            "type": "string",
            "description": "Ability (the BASE form's ability when this is a Mega).",
        },
        "nature": {"type": "string"},
        "evs": {
            "type": "object",
            "additionalProperties": {"type": "integer"},
            "description": "Level-50 EVs.",
        },
        "ivs": {"type": "object", "additionalProperties": {"type": "integer"}},
        "level": {"type": "integer", "description": "Level (default 50)."},
        "moves": {"type": "array", "items": {"type": "string"}},
        "is_mega": {"type": "boolean"},
    },
    "required": ["name"],
}


def _base_name(name: str) -> str:
    if name.lower().startswith("mega "):
        return name[5:].strip()
    return name.strip()


def _listable_abilities(ctx, name: str, gender: str = "") -> list[str]:
    """Legal abilities the model should WRITE for a species.

    Megas are written with their BASE form's ability, so for a mega we return
    the base species' abilities (matching the format's listing convention).
    """
    store = ctx.store
    p = pokemon_from_set({"name": name, "gender": gender}, store)
    if p.is_mega:
        base_p = p.model_copy(deep=True)
        base_p.is_mega = False
        base_p.item = ""
        base_p.name = _base_name(p.name)
        return sorted(set(store.abilities_for(base_p)))
    return sorted(set(store.abilities_for(p)))


@register(
    name="species_info",
    description=(
        "Resolve a species (base form, Mega, or selectable form) to its types, base "
        "stats, legal abilities, Mega Stone, and selectable forms. Call this before "
        "picking a Pokémon to confirm it is legal and learn its options."
    ),
    parameters={
        "type": "object",
        "properties": {
            "name": {
                "type": "string",
                "description": "Species display name, e.g. 'Gyarados', 'Mega Gyarados', 'Rotom-Wash'.",
            },
            "gender": {
                "type": "string",
                "enum": ["male", "female"],
                "description": "Only for Basculegion / Meowstic.",
            },
        },
        "required": ["name"],
    },
)
def species_info(ctx, args: dict) -> dict:
    store: RefStore = ctx.store
    name = str(args.get("name") or "").strip()
    gender = str(args.get("gender") or "")
    p = pokemon_from_set({"name": name, "gender": gender}, store)
    info = store.resolve_name(name, gender or None)
    base = _base_name(name)
    stats = store.base_stats_for(p)
    stone = ctx.validator._stone_for(base) if base else ""
    forms = [
        f["name"]
        for _k, fs in store.selectable_forms([base]).items()
        for f in fs
    ]
    return {
        "resolved_name": name,
        "base_name": base,
        "id": (info or {}).get("id", ""),
        "is_mega": p.is_mega,
        "types": store.types_for(p),
        "base_stats": stats.model_dump(by_alias=True) if stats else {},
        "abilities": _listable_abilities(ctx, name, gender),
        "mega_stone": stone,
        "forms": sorted(set(forms)),
    }


@register(
    name="list_legal_moves",
    description=(
        "Return a species' legal moves (type/power/category + meta usage % per "
        "move), strongest/most-used first and capped at ~40. When Pikalytics "
        "usage data is available the actually-used meta moves come first, so the "
        "result is lean and relevant. Raise 'limit' up to 100 for the full "
        "movepool. For legality of moves you already picked, prefer check_legality."
    ),
    parameters={
        "type": "object",
        "properties": {
            "species": {"type": "string", "description": "Species display name."},
            "gender": {
                "type": "string",
                "enum": ["male", "female"],
                "description": "Only for Basculegion / Meowstic.",
            },
            "limit": {
                "type": "integer",
                "description": "Max moves to return (default 40, max 100).",
            },
        },
        "required": ["species"],
    },
)
def list_legal_moves(ctx, args: dict) -> dict:
    store: RefStore = ctx.store
    name = str(args.get("species") or args.get("name") or "").strip()
    gender = str(args.get("gender") or "")
    p = pokemon_from_set({"name": name, "gender": gender}, store)
    moves = store.learnset_moves(p)
    if not moves:
        return {"moves": [], "count": 0, "truncated": False,
                "note": f"no learnset data for '{name}'"}
    limit = min(max(int(args.get("limit") or 40), 1), 100)
    used = usage_moves(name)
    rows = []
    for m in moves:
        entry = store.move(m) or {}
        disp = entry.get("name") or m
        rows.append({
            "name": disp,
            "type": entry.get("type", ""),
            "power": entry.get("basePower") or 0,
            "category": entry.get("category", ""),
            "usage_percent": round(used.get(disp, 0.0), 1),
        })
    # meta-used moves first (by usage), then the rest by power
    used_rows = [r for r in rows if r["usage_percent"] > 0]
    used_rows.sort(key=lambda r: -r["usage_percent"])
    other_rows = [r for r in rows if r["usage_percent"] == 0]
    other_rows.sort(key=lambda r: (-r["power"], r["name"]))
    rows = used_rows + other_rows[: max(0, limit - len(used_rows))]
    return {
        "moves": rows[:limit],
        "count": len(moves),
        "truncated": len(moves) > limit,
        "usage_source": "pikalytics" if used else "",
    }


@register(
    name="list_legal_abilities",
    description=(
        "Return the legal abilities for a species. For a Mega, returns the BASE "
        "form's abilities — the convention is to write the base ability on a Mega."
    ),
    parameters={
        "type": "object",
        "properties": {
            "species": {"type": "string", "description": "Species display name."},
            "gender": {
                "type": "string",
                "enum": ["male", "female"],
                "description": "Only for Basculegion / Meowstic.",
            },
        },
        "required": ["species"],
    },
)
def list_legal_abilities(ctx, args: dict) -> dict:
    name = str(args.get("species") or args.get("name") or "").strip()
    gender = str(args.get("gender") or "")
    return {"abilities": _listable_abilities(ctx, name, gender)}


@register(
    name="list_legal_items",
    description=(
        "Return item guidance for a species: its Mega Stone (if it has one) and a "
        "note. Held items are otherwise universal (any real item is legal)."
    ),
    parameters={
        "type": "object",
        "properties": {
            "species": {"type": "string", "description": "Species display name."},
        },
        "required": ["species"],
    },
)
def list_legal_items(ctx, args: dict) -> dict:
    base = _base_name(str(args.get("species") or "").strip())
    stone = ctx.validator._stone_for(base) if base else ""
    return {
        "mega_stone": stone,
        "note": (
            "Any real held item is legal for a base species; to run a Mega, hold "
            + (f"'{stone}'" if stone else "its own Mega Stone")
            + " and write the name as 'Mega <Species>'."
        ),
    }


@register(
    name="check_legality",
    description=(
        "Validate a whole team against the regulation's legality rules and return "
        "every issue found (empty list = fully legal). Call this on the assembled "
        "team BEFORE finalizing; if it reports issues, fix them and re-check."
    ),
    parameters={
        "type": "object",
        "properties": {
            "team": {
                "type": "object",
                "properties": {
                    "pokemon": {"type": "array", "items": SET_SCHEMA},
                },
                "required": ["pokemon"],
                "description": "The team being built (list of 6 Pokémon sets).",
            }
        },
        "required": ["team"],
    },
)
def check_legality(ctx, args: dict) -> dict:
    team_data = args.get("team") or {}
    team = Team()
    for pk in (team_data.get("pokemon") or []):
        team.pokemon.append(pokemon_from_set(pk, ctx.store))
    issues = ctx.validator.legality_report(team)
    return {"issues": issues}


def _roster_names() -> tuple[list[str], list[str]]:
    data = json.loads((REFS_DIR / "champions_roster.json").read_text(encoding="utf-8"))
    return (
        [r["name"] for r in data.get("available", [])],
        [r["name"] for r in data.get("mega_forms", [])],
    )


@register(
    name="search_roster",
    description=(
        "Search the legal roster by type / minimum stats to discover candidates "
        "that fit a role (e.g. a fast special Electric attacker). Returns name, "
        "types, base stats and abilities. Use this instead of guessing what is legal."
    ),
    parameters={
        "type": "object",
        "properties": {
            "types": {
                "type": "array",
                "items": {"type": "string"},
                "description": "Required types (any-of; e.g. ['Water', 'Ghost']).",
            },
            "min_spe": {"type": "integer", "description": "Minimum base Speed."},
            "min_atk": {"type": "integer", "description": "Minimum base Attack."},
            "min_spa": {"type": "integer", "description": "Minimum base Sp. Atk."},
            "limit": {"type": "integer", "description": "Max results (default 20)."},
        },
    },
)
def search_roster(ctx, args: dict) -> dict:
    store: RefStore = ctx.store
    types = [str(t).capitalize() for t in (args.get("types") or [])]
    min_spe = args.get("min_spe")
    min_atk = args.get("min_atk")
    min_spa = args.get("min_spa")
    limit = max(int(args.get("limit") or 20), 1)
    base_names, mega_names = _roster_names()
    results = []

    def _consider(name: str) -> None:
        p = pokemon_from_set({"name": name}, store)
        stats = store.base_stats_for(p)
        if not stats:
            return
        if types and not (set(store.types_for(p)) & set(types)):
            return
        if min_spe is not None and stats.spe < min_spe:
            return
        if min_atk is not None and stats.atk < min_atk:
            return
        if min_spa is not None and stats.spa < min_spa:
            return
        results.append({
            "name": name,
            "types": store.types_for(p),
            "base_stats": stats.model_dump(by_alias=True),
            "abilities": sorted(set(store.abilities_for(p))),
        })

    for name in base_names:
        _consider(name)
    for name in mega_names:
        _consider(name)
    return {"results": results[:limit], "count": len(results)}