"""Threat model and counter matrix (deterministic engine output)."""
from __future__ import annotations

from pydantic import BaseModel, Field

from .domain import SetFrequency, Team


class MetaThreat(BaseModel):
    """A Pokémon + its most common set that we need to beat."""

    set_frequency: SetFrequency = Field(default_factory=SetFrequency)
    teams_used_on: int = 0
    archetype: str = ""


class ThreatModel(BaseModel):
    """Aggregated view of the selected meta teams."""

    regulation_id: str = ""
    date_range: str = ""
    threats: list[MetaThreat] = Field(default_factory=list)
    archetypes: list[Archetype] = Field(default_factory=list)
    source_teams: list[Team] = Field(default_factory=list)
    generated_at: str = ""


class Archetype(BaseModel):
    name: str = ""
    team: Team = Field(default_factory=Team)
    usage_count: int = 0
    threats: list[str] = Field(default_factory=list)


class CounterOption(BaseModel):
    """A Pokémon that beats a specific threat, with justification."""

    pokemon: str = ""  # canonical id or name
    roles: list[str] = Field(default_factory=list)
    reasoning: str = ""
    ko_after: str = ""  # e.g. "OHKO", "2HKO"
    survives: str = ""  # e.g. "always", "83% of the time"
    calc_note: str = ""
    usage_percent: float = 0.0  # observed meta usage; 0 for non-meta roster mons


class ThreatCounter(BaseModel):
    threat_name: str = ""
    counters: list[CounterOption] = Field(default_factory=list)


class CounterMatrix(BaseModel):
    """Per-threat ranked counters across the whole available roster."""

    regulation_id: str = ""
    entries: list[ThreatCounter] = Field(default_factory=list)
    weaknesses: dict[str, list[str]] = Field(default_factory=dict)

    def as_prompt_context(self) -> str:
        lines = []
        for entry in self.entries:
            lines.append(f"- {entry.threat_name}:")
            for c in entry.counters[:8]:
                usage = f", {c.usage_percent:.0f}% usage" if c.usage_percent > 0 else ", unranked"
                lines.append(
                    f"    * {c.pokemon} — {c.ko_after} / {c.survives}{usage} ({c.reasoning})"
                )
        return "\n".join(lines)
