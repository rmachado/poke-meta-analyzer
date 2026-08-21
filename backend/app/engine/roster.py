"""Full legal-roster pool for counter-matrix scoring.

Draws counters from the ENTIRE legal Champions roster (base forms + megas)
instead of only the observed meta threats, so the LLM is offered legal, diverse
counter options rather than being steered toward meta mirrors (which often turn
out to be illegal or near-duplicates of one another).
"""
from __future__ import annotations

import json
import re

from app.config import REFS_DIR
from app.models.domain import Pokemon
from app.refs.store import get_store

_POOL_MOVE_SLOTS = 3  # number of attacking moves; +1 for Protect


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", s.lower())


def _default_moves(store, species_keys: str | list[str], types: list[str]) -> list[str]:
    """Deterministic 4-move set: top-power STAB, then coverage, plus Protect.

    Gives the damage engine a concrete set to score each candidate with; it is
    a heuristic default, not a competitive recommendation. Non-representative
    moves are excluded: recharge moves, negative-priority/fail-if-hit moves
    (e.g. Focus Punch), and low-accuracy nukes, so the counter matrix ranks on
    realistic, reliable coverage. ``species_keys`` may be a base species key or
    a list of keys (base + form) whose learnsets are merged.
    """
    if isinstance(species_keys, str):
        species_keys = [species_keys]
    learnset: set = set()
    for sk in species_keys:
        learnset |= set(store.learnsets.get(sk) or [])
    learnset = sorted(learnset)
    if not learnset:
        return ["Protect"]

    def _representative(entry: dict) -> bool:
        power = entry.get("basePower") or 0
        if power <= 0 or entry.get("category") == "Status":
            return False
        flags = entry.get("flags") or {}
        if flags.get("recharge"):
            return False
        priority = entry.get("priority") or 0
        if priority < 0:
            return False
        acc = entry.get("accuracy")
        if isinstance(acc, (int, float)) and acc < 90:
            return False
        return True

    stab: list[tuple[int, str]] = []
    cover: list[tuple[int, str]] = []
    for mkey in learnset:
        entry = store.move(mkey)
        if not entry or not _representative(entry):
            continue
        power = entry.get("basePower") or 0
        if entry.get("type") in types:
            stab.append((power, mkey))
        else:
            cover.append((power, mkey))
    stab.sort(key=lambda x: x[0], reverse=True)
    cover.sort(key=lambda x: x[0], reverse=True)
    picked: list[str] = []
    for _power, mkey in (stab + cover):
        if len(picked) >= _POOL_MOVE_SLOTS:
            break
        name = (store.move(mkey) or {}).get("name") or mkey
        if name not in picked:
            picked.append(name)
    if "Protect" not in picked:
        picked.append("Protect")
    return picked[:4]


def _stone_for_mega(store, mega_name: str) -> str:
    """Find the Mega Stone item for a mega form name ('' if unknown)."""
    stone_by_norm: dict[str, str] = {}
    for entry in store.items.values():
        ms = entry.get("mega_stone")
        if ms:
            for _base, form_key in ms.items():
                key = _norm(form_key).replace("mega", "")
                stone_by_norm.setdefault(key, entry.get("name"))
    return stone_by_norm.get(_norm(mega_name).replace("mega", ""), "")


def build_roster_pool() -> list[Pokemon]:
    """All legal base forms + mega forms with deterministic default sets."""
    store = get_store()
    data = json.loads((REFS_DIR / "champions_roster.json").read_text(encoding="utf-8"))
    pool: list[Pokemon] = []

    for r in data.get("available", []):
        name = r["name"]
        types = list(r.get("types") or [])
        info = store.resolve_name(name)
        moves = _default_moves(store, store.species_key_of(name), types)
        pool.append(
            Pokemon(
                id=(info or {}).get("id", ""),
                name=name, types=types, moves=moves,
                ability="", item="", nature="", is_mega=False,
            )
        )

    # selectable forms (Rotom-Wash, Ninetales-Alola, Basculegion ♀, …) so the
    # counter matrix offers the actually-usable forms, not the near-never-used
    # base form (e.g. bare Rotom).
    for base_norm, forms in store.selectable_forms(
        [r["name"] for r in data.get("available", [])]
    ).items():
        for f in forms:
            types = store.types_for(
                Pokemon(name=f["name"], id=f["id"], moves=["Protect"])
            )
            form_key = store.pokemon_key(f["name"]) or base_norm
            moves = _default_moves(store, [base_norm, form_key], types)
            pool.append(
                Pokemon(
                    id=f["id"],
                    name=f["name"], types=types, moves=moves,
                    ability="", item="", nature="", is_mega=False,
                )
            )

    for r in data.get("mega_forms", []):
        name = r["name"]
        types = list(r.get("types") or [])
        base_name = name.replace("Mega ", "").strip()
        info = store.resolve_name(base_name)
        moves = _default_moves(store, store.species_key_of(base_name), types)
        pool.append(
            Pokemon(
                id=(info or {}).get("id", ""),
                name=name, types=types, moves=moves,
                ability="", item=_stone_for_mega(store, name), nature="", is_mega=True,
            )
        )

    return pool
