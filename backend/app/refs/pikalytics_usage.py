"""Optional Pikalytics usage snapshot - meta usage per species.

Populated upfront by ``scripts/snapshot_pikalytics.py``. The tools read it to
rank a species' moves by ACTUAL meta usage, so ``list_legal_moves`` returns
lean, relevant results instead of the raw power-sorted movepool.

An absent/empty file is fine: every consumer falls back to power ordering.
"""
from __future__ import annotations

import json
import re
from functools import lru_cache
from typing import Optional

from app.config import REFS_DIR

_USAGE_FILE = REFS_DIR / "pikalytics_usage.json"


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", (s or "").lower())


@lru_cache(maxsize=None)
def load_usage() -> dict:
    """Return {normalized species -> usage record} from the snapshot file."""
    if not _USAGE_FILE.exists():
        return {}
    try:
        data = json.loads(_USAGE_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    pokemon = data.get("pokemon") or {}
    return {_norm(k): v for k, v in pokemon.items()}


def usage_for(name: str) -> Optional[dict]:
    """Return the usage record for a species display name (None if unknown)."""
    data = load_usage()
    if not data:
        return None
    key = _norm(name)
    candidates = {key}
    no_mega = key.replace("mega", "")
    if no_mega:
        candidates.add(no_mega)
        # 'Mega Charizard Y' -> 'charizardy' -> 'charizard' (strip the variant)
        candidates.add(no_mega.rstrip("xy"))
    for c in candidates:
        if c in data:
            return data[c]
    return None


def usage_moves(name: str) -> dict:
    """Map of move name -> usage percent for a species ({} when unknown)."""
    rec = usage_for(name)
    return dict(rec.get("moves") or {}) if rec else {}