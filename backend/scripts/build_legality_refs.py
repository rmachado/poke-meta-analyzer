"""Build legality reference files for the current regulation.

Downloads Showdown data and writes, into ``app/data/refs/``:
  * items.json      — {item_key: {name, mega_stone, item_user}}
  * learnsets.json  — {species_key: [move keys]} for the Champions roster only

Run from the backend directory:
    python scripts/build_legality_refs.py
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import REFS_DIR  # noqa: E402

ITEMS_URL = "https://play.pokemonshowdown.com/data/items.js"
LEARNSETS_URL = "https://play.pokemonshowdown.com/data/learnsets.json"
ABILITIES_URL = "https://play.pokemonshowdown.com/data/abilities.js"
POKEDEX_URL = "https://play.pokemonshowdown.com/data/pokedex.js"

_CHAMP_ROSTER = REFS_DIR / "champions_roster.json"
_CHAMP_OVERRIDES = REFS_DIR / "champions_overrides.json"


def _fetch(url: str) -> bytes:
    req = urllib.request.Request(
        url, headers={"User-Agent": "Mozilla/5.0 (PokeMetaAnalyzer; ref build script)"}
    )
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", s.lower())


def species_key(name: str) -> str:
    """Map a display name to a Showdown species key (megas -> base species)."""
    s = name
    if s.startswith("Mega "):
        s = s[5:]
    s = re.sub(r"\b[XZY]\b$", "", s.strip())
    return _norm(s)


def build_items() -> dict:
    raw = _fetch(ITEMS_URL).decode()
    tmp = Path("/tmp/opencode/pma_items.js")
    tmp.parent.mkdir(parents=True, exist_ok=True)
    tmp.write_text(raw)
    out = subprocess.check_output(
        ["node", "-e", "console.log(JSON.stringify(require('/tmp/opencode/pma_items.js').BattleItems||{}))"],
        text=True,
    )
    battle_items = json.loads(out)
    items = {}
    for key, entry in battle_items.items():
        name = entry.get("name") or key
        mega = entry.get("megaStone") or {}
        items[key] = {
            "name": name,
            "mega_stone": mega,
            "item_user": entry.get("itemUser", []),
        }
    # Champions-only Mega Stones (not in Showdown SV data): the override map is
    # keyed by item name and each entry lists the mega form, e.g.
    # "Floettite" -> {"name": "Mega  Floette", ...}.
    overrides = json.loads(_CHAMP_OVERRIDES.read_text(encoding="utf-8"))
    for stone, entry in overrides.get("pokemon", {}).items():
        key = _norm(stone)
        # skip family parents: overrides keyed "Charizardite"/"Raichunite" are
        # the parent of the real "Charizardite X"/"Raichunite X" items already
        # present from Showdown data (as "charizarditex", "raichunitey", ...)
        if any(_norm(k).startswith(key) or _norm(v.get("name", "")).startswith(key)
               for k, v in items.items()):
            continue
        species = re.sub(r"\bMega\b", "", entry.get("name", "")).strip()
        items[key] = {
            "name": stone,
            "mega_stone": {species: f"{species}-Mega"},
            "item_user": [species],
        }
    return items


def build_abilities() -> dict:
    raw = _fetch(ABILITIES_URL).decode()
    tmp = Path("/tmp/opencode/pma_abilities.js")
    tmp.parent.mkdir(parents=True, exist_ok=True)
    tmp.write_text(raw)
    out = subprocess.check_output(
        ["node", "-e", "console.log(JSON.stringify(require('/tmp/opencode/pma_abilities.js').BattleAbilities||{}))"],
        text=True,
    )
    battle = json.loads(out)
    return {key: {"name": entry.get("name") or key} for key, entry in battle.items()}


def _load_pokedex() -> dict:
    raw = _fetch(POKEDEX_URL).decode()
    tmp = Path("/tmp/opencode/pma_pokedex.js")
    tmp.parent.mkdir(parents=True, exist_ok=True)
    tmp.write_text(raw)
    out = subprocess.check_output(
        ["node", "-e", "console.log(JSON.stringify(require('/tmp/opencode/pma_pokedex.js').BattlePokedex||{}))"],
        text=True,
    )
    return json.loads(out)


def build_prevo_map() -> tuple[dict, dict]:
    """Return (species key -> set of all pre-evolution keys, parsed pokedex).

    Evolved Pokémon inherit their pre-evolutions' (egg/level) moves — the
    Showdown learnset.json does NOT inline those, so e.g. Bisharp/Kingambit
    miss Sucker Punch (which Pawniard has) and Conkeldurr misses Mach Punch
    (which Timburr has). We recompute them from the pokedex prevo chain.
    """
    pokedex = _load_pokedex()
    prevo_of: dict[str, str] = {}
    for key, entry in pokedex.items():
        pv = entry.get("prevo")
        if isinstance(pv, str):
            prevo_of[key] = species_key(pv)
    result: dict[str, set] = {}
    for key in pokedex:
        chain: set = set()
        cur = prevo_of.get(key)
        guard = 0
        while cur and guard < 20:
            chain.add(cur)
            cur = prevo_of.get(cur)
            guard += 1
        result[key] = chain
    return result, pokedex


def build_learnsets() -> dict:
    roster = json.loads(_CHAMP_ROSTER.read_text(encoding="utf-8"))
    names = [r["name"] for r in roster.get("available", [])]
    names += [r["name"] for r in roster.get("mega_forms", [])]
    keys = {species_key(n) for n in names}
    raw = json.loads(_fetch(LEARNSETS_URL).decode())
    prevo, pokedex = build_prevo_map()
    # selectable forms (Rotom-Wash, Ninetales-Alola, Basculegion ♀, …) have
    # their OWN Showdown learnset entries that ADD form moves (Hydro Pump,
    # Blizzard, …) to the base species' learnset. Include those keys.
    roster_keys = {
        species_key(n["name"]) for n in roster.get("available", [])
    }
    for entry in pokedex.values():
        base_species = entry.get("baseSpecies")
        if base_species and species_key(base_species) in roster_keys:
            keys.add(species_key(entry.get("name") or ""))
    out = {}
    for key in keys:
        moves: set = set()
        for sk in [key] + sorted(
            s for s in prevo.get(key, set()) if s in raw
        ):
            entry = raw.get(sk)
            if entry and entry.get("learnset"):
                moves |= set(entry["learnset"].keys())
        if moves:
            out[key] = sorted(moves)
    return out


def main() -> None:
    items = build_items()
    (REFS_DIR / "items.json").write_text(
        json.dumps(items, indent=1, sort_keys=True), encoding="utf-8"
    )
    learnsets = build_learnsets()
    (REFS_DIR / "learnsets.json").write_text(
        json.dumps(learnsets, indent=1, sort_keys=True), encoding="utf-8"
    )
    abilities = build_abilities()
    (REFS_DIR / "abilities.json").write_text(
        json.dumps(abilities, indent=1, sort_keys=True), encoding="utf-8"
    )
    print(f"items.json:      {len(items)} items -> {REFS_DIR / 'items.json'}")
    print(f"learnsets.json:  {len(learnsets)} species -> {REFS_DIR / 'learnsets.json'}")
    print(f"abilities.json:  {len(abilities)} abilities -> {REFS_DIR / 'abilities.json'}")


if __name__ == "__main__":
    main()