"""Render a Team to a pokepaste / Showdown-export string."""
from __future__ import annotations

from app.models.domain import Team


def stat_order_key(stat: str) -> str:
    return {
        "hp": "HP", "atk": "Atk", "def": "Def", "spa": "SpA",
        "spd": "SpD", "spe": "Spe",
    }.get(stat, stat)


SHOWDOWN_EV_SCALE = 252
CHAMPIONS_EV_SCALE = 32


def to_champions_efforts(evs: dict[str, int]) -> dict[str, int]:
    """Scale a Showdown EV spread (0-252) to Pokémon Champions (0-32).

    Champions trains each stat on a 0-32 base instead of Showdown's 0-252, so
    e.g. 252/252/4 becomes 32/32/1. Values are clamped to [0, 32]; stats with
    no investment are dropped from the result.
    """
    out: dict[str, int] = {}
    for stat, value in (evs or {}).items():
        if value <= 0:
            continue
        scaled = round(value * CHAMPIONS_EV_SCALE / SHOWDOWN_EV_SCALE)
        if scaled > 0:
            out[stat] = max(0, min(CHAMPIONS_EV_SCALE, scaled))
    return out


def to_pokepaste(team: Team) -> str:
    blocks = []
    for p in team.pokemon:
        lines = []
        name = p.display_name
        low = name.lower()
        if p.gender == "female" and "♀" not in name and not low.endswith("-f"):
            name += "-F"
        elif p.gender == "male" and "♂" not in name and not low.endswith("-m"):
            name += "-M"
        item = f" @ {p.item}" if p.item else ""
        lines.append(f"{name}{item}")
        if p.ability:
            lines.append(f"Ability: {p.ability}")
        lines.append(f"Level: {p.level or 50}")
        lines.append("Tera Type: None")
        efforts = to_champions_efforts(p.evs)
        if efforts:
            ordered = sorted(efforts.items(), key=lambda kv: -kv[1])
            lines.append("EVs: " + " / ".join(f"{v} {stat_order_key(k)}" for k, v in ordered))
        if p.nature:
            lines.append(f"{p.nature} Nature")
        if p.ivs:
            lines.append("IVs: " + " / ".join(f"{v} {stat_order_key(k)}" for k, v in sorted(p.ivs.items(), key=lambda kv: stat_order_key(kv[0]))))
        for m in p.moves:
            lines.append(f"- {m}")
        blocks.append("\n".join(lines))
    return "\n\n".join(blocks)