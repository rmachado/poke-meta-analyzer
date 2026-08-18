"""Pokepaste provider — teams supplied directly by the user.

No network access; parse_paste is the primary entry point. top-teams and
usage return empty results (the user selects/enters everything manually).
"""
from __future__ import annotations

from typing import Optional

from app.models.domain import Team, UsageProfile
from app.providers.base import MetaProvider
from app.providers.pokepaste import parse_pokepaste
from app.refs.store import get_store


class PokepasteProvider(MetaProvider):
    id = "pokepaste"
    name = "My own pokepastes"

    async def list_top_teams(
        self, regulation: str, date_range: str, limit: int = 30
    ) -> list[Team]:
        return []

    async def get_usage(
        self, pokemon_id: str, regulation: str, date_range: str
    ) -> Optional[UsageProfile]:
        return None

    def parse_paste(self, raw: str, source_url: str = "") -> Team:
        return parse_pokepaste(raw, source_url=source_url, resolve_name=get_store().resolve_name)

    async def list_pokemon(self) -> list[dict]:
        return []
