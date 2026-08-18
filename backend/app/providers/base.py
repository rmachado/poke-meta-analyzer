"""Provider abstraction.

A MetaProvider is any deterministic source of teams + usage + reference data.
New providers (pikalytics, custom CSVs, …) implement this ABC and register
themselves; the rest of the pipeline never knows the difference.
"""
from __future__ import annotations

import abc
from typing import Optional

from app.models.domain import Team, UsageProfile


class ProviderError(Exception):
    """Raised when a provider cannot serve a request."""


class MetaProvider(abc.ABC):
    id: str = "base"
    name: str = "Base provider"

    # ---- teams --------------------------------------------------------------
    @abc.abstractmethod
    async def list_top_teams(
        self,
        regulation: str,
        date_range: str,
        limit: int = 30,
    ) -> list[Team]:
        """Return the most successful recent teams for a regulation."""

    # ---- usage --------------------------------------------------------------
    @abc.abstractmethod
    async def get_usage(
        self,
        pokemon_id: str,
        regulation: str,
        date_range: str,
    ) -> Optional[UsageProfile]:
        """Return usage + most common set for a Pokémon (or None)."""

    # ---- pastes -------------------------------------------------------------
    @abc.abstractmethod
    def parse_paste(self, raw: str, source_url: str = "") -> Team:
        """Parse a pokepaste (or showdown export) into a structured Team."""

    # ---- reference data ------------------------------------------------------
    @abc.abstractmethod
    async def list_pokemon(self) -> list[dict]:
        """Return canonical [{id, name}] for the game's roster."""

    def is_available(self) -> bool:
        return True

    def describe(self) -> dict:
        return {"id": self.id, "name": self.name}
