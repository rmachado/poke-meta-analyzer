"""Stat computation (Level 50, gen 6+ formula)."""
from __future__ import annotations

NATURES: dict[str, tuple[str, str]] = {
    "Adamant": ("atk", "spa"), "Bashful": ("", ""), "Bold": ("def", "atk"),
    "Brave": ("atk", "spe"), "Calm": ("spd", "atk"), "Careful": ("spd", "spa"),
    "Docile": ("", ""), "Gentle": ("spd", "def"), "Hardy": ("", ""),
    "Hasty": ("spe", "def"), "Impish": ("def", "spa"), "Jolly": ("spe", "spa"),
    "Lax": ("def", "spd"), "Lonely": ("atk", "def"), "Mild": ("spa", "def"),
    "Modest": ("spa", "atk"), "Naive": ("spe", "spd"), "Naughty": ("atk", "spd"),
    "Quiet": ("spa", "spe"), "Quirky": ("", ""), "Rash": ("spa", "spd"),
    "Relaxed": ("def", "spe"), "Sassy": ("spd", "spe"), "Serious": ("", ""),
    "Timid": ("spe", "atk"),
}


def nature_multipliers(nature: str) -> dict[str, float]:
    mults = {k: 1.0 for k in ("hp", "atk", "def", "spa", "spd", "spe")}
    boosted, hindered = NATURES.get(nature, ("", ""))
    if boosted:
        mults[boosted] = 1.1
    if hindered:
        mults[hindered] = 0.9
    return mults


def stat_at_level(
    base: int,
    ev: int,
    iv: int = 31,
    level: int = 50,
    nature_mult: float = 1.0,
    hp: bool = False,
) -> int:
    """Gen 6+ stat formula at a fixed level."""
    stat = ((2 * base + iv + ev // 4) * level) // 100
    if hp:
        return stat + level + 10
    return (stat + 5) * nature_mult // 1


def full_stats(base_stats: dict, evs: dict, nature: str, level: int = 50) -> dict:
    mults = nature_multipliers(nature)
    out = {}
    for key in ("hp", "atk", "def", "spa", "spd", "spe"):
        base = base_stats.get(key, 0)
        ev = evs.get(key, 0)
        out[key] = stat_at_level(
            base, ev, level=level, nature_mult=mults[key], hp=(key == "hp")
        )
    return out
