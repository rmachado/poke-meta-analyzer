"""Deterministic playstyle/archetype verification.

Checks whether a generated team actually contains the *mechanics* behind a
requested playstyle (weather setters, Trick Room, screens, etc.) rather than
just being labelled as such by the LLM.
"""
from __future__ import annotations

import re

from app.models.domain import Pokemon, Team


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", (s or "").lower())


# style keyword -> required mechanics. A team matches if it has at least one
# enabler and, where listed, a secondary signal (abuser) to be credible.
_KEYWORD_RULES: dict[str, dict] = {
    "rain": {
        "enablers": {"moves": {"raindance", "weatherball"}, "abilities": {"drizzle"}},
        "abusers": {"abilities": {"swiftswim"}},
    },
    "sun": {
        "enablers": {"moves": {"sunnyday", "weatherball"}, "abilities": {"drought", "orichalcumpulse"}},
        "abusers": {"abilities": {"chlorophyll", "solarpower", "protosynthesis"}},
    },
    "sand": {
        "enablers": {"abilities": {"sandstream"}},
        "abusers": {"abilities": {"sandrush", "sandforce", "sandveil"}},
    },
    "snow": {
        "enablers": {"abilities": {"snowwarning"}},
        "abusers": {"abilities": {"slushrush", "snowcloak", "icebody"}},
    },
    "hail": {
        "enablers": {"abilities": {"snowwarning"}},
        "abusers": {"abilities": {"slushrush", "snowcloak", "icebody"}},
    },
    "trickroom": {
        "enablers": {"moves": {"trickroom"}},
        # credible TR: the setter plus at least 2 teammates slower than ~60 base spe
        "abusers": {"slower_than": 60, "count": 2},
    },
    "screens": {
        "enablers": {"moves": {"reflect", "lightscreen", "auroraveil"}},
        "abusers": {},
    },
    "tailwind": {
        "enablers": {"moves": {"tailwind"}},
        "abusers": {},
    },
    "weather": {
        "enablers": {"moves": {"raindance", "sunnyday", "sandstorm", "hail", "snowscape"},
                     "abilities": {"drizzle", "drought", "sandstream", "snowwarning"}},
        "abusers": {},
    },
}

_ALIASES = {
    "tr": "trickroom",
    "pr": "trickroom",
    "room": "trickroom",
    "web": "stickyweb",
    "stall balance": "stall",
    "balanced": "stall",
    "balance": "stall",
    "bulky": "stall",
    "defensive": "stall",
    "offensive": "offense",
    "hyper offense": "offense",
    "hailstorm": "snow",
}

_SPECIAL = {"stall", "offense"}


def _canonical(style: str) -> str:
    key = _norm(style)
    return _ALIASES.get(key, key)


# pretty-print helpers for canonical keys
_PRETTY = {"trickroom": "trick room", "stickyweb": "sticky web"}


def _display(style: str) -> str:
    return _PRETTY.get(_canonical(style), style.strip())


def _team_signals(team: Team) -> tuple[set, set, set, list[Pokemon]]:
    moves: set = set()
    abilities: set = set()
    items: set = set()
    for p in team.pokemon:
        moves |= {_norm(m) for m in p.moves}
        abilities.add(_norm(p.ability))
        items.add(_norm(p.item))
    return moves, abilities, items, team.pokemon


def match_style(team: Team, style: str) -> bool:
    """True if the team demonstrably contains the requested style's mechanics."""
    key = _canonical(style)
    if key in _SPECIAL:
        return True  # generic labels are not mechanically checkable
    rule = _KEYWORD_RULES.get(key)
    if rule is None:
        return True  # unknown style -> don't over-restrict
    moves, abilities, items, mons = _team_signals(team)
    enabled = any(m in moves for m in rule["enablers"].get("moves", ())) or any(
        a in abilities for a in rule["enablers"].get("abilities", ())
    )
    if not enabled:
        return False
    abusers = rule["abusers"]
    if not abusers:
        return True
    if abusers.get("moves"):
        if not any(m in moves for m in abusers["moves"]):
            return False
    if abusers.get("abilities"):
        if not any(a in abilities for a in abusers["abilities"]):
            return False
    if "slower_than" in abusers:
        # count teammates with what is clearly a slow-TR profile (no speed EV
        # emphasis or nature boost; approximated by having few/no speed EVs)
        slow = [
            p for p in mons
            if p.evs.get("spe", 0) < 100
        ]
        if len(slow) < abusers["count"]:
            return False
    return True


def uncovered_styles(teams: list[Team], styles: list[str]) -> list[str]:
    """Styles from ``styles`` not actually represented by any team."""
    if not styles:
        return []
    missing = []
    covered = set()
    for s in styles:
        key = _canonical(s)
        if key in covered:
            continue
        if any(match_style(t, key) for t in teams):
            covered.add(key)
            continue
        missing.append(_display(s))
        covered.add(key)
    return missing