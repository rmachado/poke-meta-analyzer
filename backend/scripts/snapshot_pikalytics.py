"""Snapshot Pikalytics usage stats into app/data/refs/pikalytics_usage.json.

Pikalytics provides per-Pokémon usage stats (moves / abilities / items / EV
spread / teammates with usage %) over the recent tournament field. The tools
read this snapshot to rank a species' moves by ACTUAL meta usage, so
``list_legal_moves`` returns lean, relevant results.

By default EVERY legal Pokémon is fetched. Run from backend:
  python -m scripts.snapshot_pikalytics [regulation] [limit]
"""
from __future__ import annotations

import asyncio
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import get_settings  # noqa: E402
from app.providers.pikalytics import PikalyticsProvider  # noqa: E402
from app.refs.pikalytics_usage import _USAGE_FILE  # noqa: E402


async def main() -> None:
    regulation = sys.argv[1] if len(sys.argv) > 1 else get_settings().default_regulation
    limit = int(sys.argv[2]) if len(sys.argv) > 2 else None
    provider = PikalyticsProvider()
    fmt = provider._format(regulation)
    label = "all legal Pokémon" if limit is None else f"top {limit} Pokémon"
    print(f"fetching Pikalytics usage for {fmt} ({label})...")
    pokemon = await provider.fetch_usage_snapshot(regulation, limit=limit)
    payload = {
        "regulation": regulation,
        "format": fmt,
        "updated_at": time.strftime("%Y-%m-%d"),
        "pokemon": pokemon,
    }
    _USAGE_FILE.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    with_usage = sum(1 for r in pokemon.values() if r.get("moves"))
    print(f"wrote {len(pokemon)} Pokémon ({with_usage} with move usage) to {_USAGE_FILE}")


if __name__ == "__main__":
    asyncio.run(main())