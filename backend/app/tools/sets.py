"""Helpers to turn JSON tool arguments into domain ``Pokemon`` / stat lines.

Shared by every tool that takes a "set" (species + item + ability + nature +
EVs + moves) so all tools parse and resolve sets identically (forms, genders,
megas, Mega-Stone detection).
"""
from __future__ import annotations

from app.engine.damage import stat_value
from app.models.domain import Pokemon
from app.refs.store import RefStore

STAT_KEYS = ("hp", "atk", "def", "spa", "spd", "spe")


def pokemon_from_set(s: dict, store: RefStore) -> Pokemon:
    """Build a domain ``Pokemon`` from a tool-argument set dict."""
    s = s or {}
    name = (s.get("name") or "").strip()
    gender = (s.get("gender") or "").strip().lower()
    if gender not in ("male", "female", "m", "f"):
        gender = ""
    gender = {"m": "male", "f": "female"}.get(gender, gender)
    is_mega = name.lower().startswith("mega ") or bool(s.get("is_mega"))
    info = store.resolve_name(name, gender or None)
    item = (s.get("item") or "").strip()
    p = Pokemon(
        name=name,
        gender=gender,
        id=(info or {}).get("id", ""),
        item=item,
        ability=(s.get("ability") or "").strip(),
        nature=(s.get("nature") or "").strip(),
        level=int(s.get("level") or 50),
        evs={k: int(v) for k, v in (s.get("evs") or {}).items() if k in STAT_KEYS},
        ivs={k: int(v) for k, v in (s.get("ivs") or {}).items() if k in STAT_KEYS},
        moves=[m.strip() for m in (s.get("moves") or [])][:4],
        is_mega=is_mega,
    )
    # a Mega Stone held by a base-form name means "this is the Mega form"
    if not p.is_mega:
        entry = store.item(item)
        if entry and entry.get("mega_stone"):
            p.is_mega = True
    if info and not p.types:
        p.types = list(info.get("types", []))
    return p


def stat_line(pokemon: Pokemon, store: RefStore) -> dict:
    """Effective Level-50 stat line (EV/IV/nature + stat-boosting items)."""
    base = store.base_stats_for(pokemon)
    if not base:
        return {}
    base_d = base.model_dump(by_alias=True)
    return {k: stat_value(pokemon, base_d, k, store) for k in STAT_KEYS}


def stats_for_set(s: dict, store: RefStore) -> dict:
    return stat_line(pokemon_from_set(s, store), store)