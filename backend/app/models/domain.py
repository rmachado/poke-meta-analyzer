"""Core domain models shared across providers, engine and builders."""
from __future__ import annotations

from enum import Enum
from typing import Optional

from pydantic import BaseModel, Field


class MoveCategory(str, Enum):
    PHYSICAL = "physical"
    SPECIAL = "special"
    STATUS = "status"


class StatLine(BaseModel):
    """Base stats (or generated stats) for a Pokémon."""

    hp: int = 0
    atk: int = 0
    def_: int = Field(default=0, alias="def")
    spa: int = 0
    spd: int = 0
    spe: int = 0

    model_config = {"populate_by_name": True}


class Pokemon(BaseModel):
    """A single Pokémon with a concrete set (item/ability/moves/spread)."""

    id: str = ""  # canonical id, e.g. "983" or "059-h"
    name: str = ""
    gender: str = ""  # "" / "male" / "female" (gender-differentiated species)
    types: list[str] = []
    item: str = ""
    ability: str = ""
    level: int = 50
    nature: str = ""
    evs: dict[str, int] = Field(default_factory=dict)  # {"hp": 252, ...}
    ivs: dict[str, int] = Field(default_factory=dict)
    moves: list[str] = Field(default_factory=list)
    base_stats: Optional[StatLine] = None
    is_mega: bool = False
    source_url: str = ""

    @property
    def display_name(self) -> str:
        return self.name or self.id


class Team(BaseModel):
    """A 6-mon team."""

    name: str = ""
    pokemon: list[Pokemon] = Field(default_factory=list)
    source_provider: str = ""
    source_url: str = ""
    record: str = ""
    placement: int = 0

    @property
    def pokemon_names(self) -> list[str]:
        return [p.display_name for p in self.pokemon]

    def record_score(self) -> int:
        """Estimate competitiveness from a 'W-L-T' record (default 0)."""
        if not self.record:
            return 0
        try:
            wins, losses, *_ = (int(x) for x in self.record.split("-"))
            return wins * 10 - losses * 2
        except (ValueError, AttributeError):
            return 0


class SetFrequency(BaseModel):
    """A Pokémon, its most common set, and its usage."""
    pokemon: Pokemon = Field(default_factory=Pokemon)
    usage_percent: float = 0.0
    item_percent: float = 0.0
    ability_percent: float = 0.0
    move_percents: dict[str, float] = Field(default_factory=dict)


class UsageProfile(BaseModel):
    """Per-Pokémon usage summary returned by a provider."""
    pokemon_id: str = ""
    name: str = ""
    types: list[str] = []
    base_stats: Optional[StatLine] = None
    usage_percent: float = 0.0
    abilities: dict[str, float] = Field(default_factory=dict)
    items: dict[str, float] = Field(default_factory=dict)
    moves: dict[str, float] = Field(default_factory=dict)
    teammates: dict[str, float] = Field(default_factory=dict)
    spreads: list[dict] = Field(default_factory=list)
