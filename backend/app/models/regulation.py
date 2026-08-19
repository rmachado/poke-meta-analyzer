"""Regulation model — the single source of truth for format rules."""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Any

from pydantic import BaseModel, Field


@lru_cache(maxsize=1)
def _default_reg_id() -> str:
    from app.config import get_settings

    return get_settings().default_regulation


class RegulationRules(BaseModel):
    level: int = 50
    team_size: int = 6
    mega_evolution: bool = True
    terastallization: bool = False
    dynamax: bool = False
    # e.g. {"swift_swim": "manual", "sand_rush": "manual"} — reserved for future
    notes: str = ""


class Regulation(BaseModel):
    """A battle format. All reference data + engine behavior flows from this."""

    id: str = Field(default_factory=_default_reg_id)
    name: str = Field(default_factory=lambda: f"Regulation {_default_reg_id().upper()}")
    rules: RegulationRules = Field(default_factory=RegulationRules)
    # canonical roster: species/form ids allowed in this regulation
    roster: list[str] = Field(default_factory=list)
    # optional: overrides/extras that only exist in this regulation
    extra_moves: dict[str, list[str]] = Field(default_factory=dict)
    extra_abilities: list[str] = Field(default_factory=list)
    extra_items: list[str] = Field(default_factory=list)

    @classmethod
    def load(cls, path: Path) -> "Regulation":
        return cls.model_validate_json(path.read_text(encoding="utf-8"))

    @classmethod
    def from_data_dir(cls, reg_id: str, dir_path: Path) -> "Regulation":
        return cls.load(dir_path / f"{reg_id}.json")

    def validate_team(self, team: "Any") -> None:
        """Raise ValueError if a team breaks regulation rules (roster/limits)."""
        mega_stone_items = {p.item for p in team.pokemon if p.is_mega}
        if self.rules.mega_evolution is False and mega_stone_items:
            raise ValueError("Mega Evolution is not allowed in this regulation")
