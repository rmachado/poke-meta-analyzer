"""Render a BuildResult to a markdown report."""
from __future__ import annotations

from app.models.report import BuildResult, ProposedTeam
from app.render.pokepaste import to_pokepaste


def render_markdown(result: BuildResult) -> str:
    lines = [
        f"# Anti-Meta Report — {result.regulation_id.upper()}",
        "",
    ]
    tm = result.threat_model
    if tm.date_range:
        lines += [f"**Window:** {tm.date_range}", ""]

    lines += ["## Metagame snapshot", ""]
    lines += ["### Top threats", ""]
    for t in tm.threats:
        s = t.set_frequency.pokemon
        moves = ", ".join(s.moves)
        lines.append(f"- **{s.display_name}** ({t.teams_used_on} uses) — {s.item} / {s.ability} / {moves}")
    lines.append("")

    lines += ["### Archetypes", ""]
    for a in tm.archetypes[:6]:
        lines.append(f"- **{a.name}** — {a.usage_count} teams")
    lines.append("")

    lines += ["## Counter matrix (deterministic)", ""]
    for entry in result.counter_matrix.entries:

        lines.append(f"### vs {entry.threat_name}")
        for c in entry.counters[:6]:
            lines.append(f"- {c.pokemon} — {c.ko_after} / {c.survives} ({c.calc_note})")
        lines.append("")

    lines += ["---", "", f"# Proposed teams ({len(result.teams)})", ""]
    for i, team in enumerate(result.teams, start=1):
        lines += _render_team(team, i)
    return "\n".join(lines)


def _render_team(team: ProposedTeam, index: int) -> list[str]:
    lines = [
        f"## {index}. {team.title}",
        f"*{team.archetype_label}*",
        "",
        "```",
        to_pokepaste(team.team),
        "```",
        "",
    ]
    if team.how_to_pilot:
        lines += ["### How to pilot", "", team.how_to_pilot, ""]
    if team.suggested_leads:
        lines += ["### Suggested leads", ""]
        for lead in team.suggested_leads:
            lines.append(f"- {lead[0]} + {lead[1]}")
        lines.append("")
    if team.key_interactions:
        lines += ["### Key interactions", ""]
        for ki in team.key_interactions:
            lines.append(f"- {ki}")
        lines.append("")
    if team.good_against:
        lines += ["### Good against", ""]
        verdict_icon = {"favored": "✅", "even": "➖", "unfavored": "⚠️"}
        for m in team.good_against:
            lines.append(f"- {verdict_icon.get(m.verdict, '')} **{m.verdict} — {m.archetype}** — {m.reasoning}")
        lines.append("")
    if team.weaknesses:
        lines += ["### Weaknesses", ""]
        for w in team.weaknesses:
            lines.append(f"- {w}")
        lines.append("")
    return lines