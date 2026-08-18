"""Render a Team to a pokepaste / Showdown-export string."""
from __future__ import annotations

from app.models.domain import Team


def stat_order_key(stat: str) -> str:
    return {
        "hp": "HP", "atk": "Atk", "def": "Def", "spa": "SpA",
        "spd": "SpD", "spe": "Spe",
    }.get(stat, stat)


def to_pokepaste(team: Team) -> str:
    blocks = []
    for p in team.pokemon:
        lines = []
        item = f" @ {p.item}" if p.item else ""
        lines.append(f"{p.display_name}{item}")
        if p.ability:
            lines.append(f"Ability: {p.ability}")
        lines.append(f"Level: {p.level or 50}")
        lines.append("Tera Type: None")
        if p.evs:
            ordered = sorted(p.evs.items(), key=lambda kv: -kv[1])
            nonzero = [(k, v) for k, v in ordered if v > 0]
            if nonzero:
                lines.append("EVs: " + " / ".join(f"{v} {stat_order_key(k)}" for k, v in nonzero))
        if p.nature:
            lines.append(f"{p.nature} Nature")
        if p.ivs:
            lines.append("IVs: " + " / ".join(f"{v} {stat_order_key(k)}" for k, v in sorted(p.ivs.items(), key=lambda kv: stat_order_key(kv[0]))))
        for m in p.moves:
            lines.append(f"- {m}")
        blocks.append("\n".join(lines))
    return "\n\n".join(blocks)