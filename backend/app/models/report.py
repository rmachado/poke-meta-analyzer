"""Report models — output of the team builder + renderers."""
from __future__ import annotations

from functools import lru_cache

from pydantic import BaseModel, Field
from pydantic import computed_field

from .domain import Team
from .threat import CounterMatrix, ThreatModel


@lru_cache(maxsize=1)
def _default_regulation() -> str:
    from app.config import get_settings

    return get_settings().default_regulation


class Matchup(BaseModel):
    """How this proposed team fares against a specific meta archetype."""

    archetype: str = ""
    verdict: str = ""  # "favored" | "even" | "unfavored"
    reasoning: str = ""


class ProposedTeam(BaseModel):
    """One full anti-meta team with piloting guidance."""

    title: str = ""
    team: Team = Field(default_factory=Team)
    archetype_label: str = ""  # e.g. "Hard Trick Room"
    how_to_pilot: str = ""
    suggested_leads: list[list[str]] = Field(default_factory=list)
    key_interactions: list[str] = Field(default_factory=list)
    good_against: list[Matchup] = Field(default_factory=list)
    weaknesses: list[str] = Field(default_factory=list)

    @computed_field
    @property
    def pokepaste(self) -> str:
        from app.render.pokepaste import to_pokepaste

        return to_pokepaste(self.team)


class BuildRequest(BaseModel):
    regulation_id: str = Field(default_factory=_default_regulation)
    builder_id: str = "llm"
    num_teams: int = 5
    targets: list[str] = Field(default_factory=list)  # archetype/playstyle hints
    extra_instructions: str = ""


class BuildResult(BaseModel):
    report_id: str = ""
    regulation_id: str = Field(default_factory=_default_regulation)
    threat_model: ThreatModel = Field(default_factory=ThreatModel)
    counter_matrix: CounterMatrix = Field(default_factory=CounterMatrix)
    teams: list[ProposedTeam] = Field(default_factory=list)
    markdown: str = ""


class AnalyzeRequest(BaseModel):
    regulation_id: str = Field(default_factory=_default_regulation)
    date_range: str = ""
    team_urls: list[str] = Field(default_factory=list)
    pastes: list[str] = Field(default_factory=list)  # raw pokepaste text
    provider: str = "labmaus"
    num_teams: int = 30
    top_threats: int = 15
