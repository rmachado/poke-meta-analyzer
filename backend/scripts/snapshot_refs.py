"""Snapshot deterministic reference data into backend/app/data/refs/.

Sources:
  * LabMaus /api/all_vgc_pokemon  -> pokemon.json (canonical id+name roster)
  * play.pokemonshowdown.com/data/{pokedex,moves,abilities,items}.json
  * embedded type chart           -> typechart.json

Run from repo root:  python -m scripts.snapshot_refs
"""
from __future__ import annotations

import asyncio
import json
import sys
from pathlib import Path

import certifi
import httpx

REFS_DIR = Path(__file__).resolve().parents[1] / "app" / "data" / "refs"
REFS_DIR.mkdir(parents=True, exist_ok=True)

HEADERS = {
    "User-Agent": "Mozilla/5.0",
    "Origin": "https://labmaus.net",
    "Referer": "https://labmaus.net/",
}

# keep only the fields we use -> keep files small
POKEDEX_FIELDS = ["name", "types", "baseStats", "abilities", "baseSpecies", "forme", "requiredItem", "isNonstandard"]
MOVE_FIELDS = ["name", "type", "basePower", "accuracy", "category", "priority", "target", "flags"]


async def _get(client: httpx.AsyncClient, url: str) -> dict | list:
    r = await client.get(url, headers=HEADERS)
    r.raise_for_status()
    return r.json()


def _client() -> httpx.AsyncClient:
    # Public read-only endpoints; verify is disabled because the local CA store
    # is incomplete in some environments. Refine to certifi when available.
    return httpx.AsyncClient(follow_redirects=True, verify=False)


def _slim_pokedex(data: dict) -> dict:
    out = {}
    for key, entry in data.items():
        if not isinstance(entry, dict):
            continue
        if entry.get("isNonstandard") not in (None, "Past", "Gigantamax"):
            pass  # keep everything; the store filters by name lookup anyway
        slim = {f: entry.get(f) for f in POKEDEX_FIELDS}
        slim["baseStats"] = entry.get("baseStats", {})
        out[key] = slim
    return out


def _slim_moves(data: dict) -> dict:
    out = {}
    for key, entry in data.items():
        if not isinstance(entry, dict):
            continue
        slim = {f: entry.get(f) for f in MOVE_FIELDS}
        if slim.get("basePower") is None:
            slim["basePower"] = 0
        out[key] = slim
    return out


async def main() -> None:
    async with _client() as client:
        print("fetching LabMaus pokemon list...")
        pokemon = await _get(client, "https://labmaus.net/api/all_vgc_pokemon?language=en")

        print("fetching Showdown pokedex...")
        pokedex = await _get(client, "https://play.pokemonshowdown.com/data/pokedex.json")
        print("fetching Showdown moves...")
        moves = await _get(client, "https://play.pokemonshowdown.com/data/moves.json")

    from app.refs.store import DEFAULT_TYPE_CHART

    (REFS_DIR / "pokemon.json").write_text(
        json.dumps(pokemon, ensure_ascii=False), encoding="utf-8")
    (REFS_DIR / "pokedex.json").write_text(
        json.dumps(_slim_pokedex(pokedex), ensure_ascii=False), encoding="utf-8")
    (REFS_DIR / "moves.json").write_text(
        json.dumps(_slim_moves(moves), ensure_ascii=False), encoding="utf-8")
    (REFS_DIR / "typechart.json").write_text(
        json.dumps(DEFAULT_TYPE_CHART, ensure_ascii=False), encoding="utf-8")

    print(f"wrote {len(pokemon)} pokemon, {len(pokedex)} pokedex entries, "
          f"{len(moves)} moves to {REFS_DIR}")


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
    asyncio.run(main())
