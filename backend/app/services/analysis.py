"""Shared analysis service — loads teams and builds threat model + counter matrix."""
from __future__ import annotations

import asyncio

import httpx

from app.engine.counters import build_counter_matrix
from app.engine.threatmodel import build_threat_model
from app.models.domain import Team
from app.models.report import AnalyzeRequest
from app.models.threat import CounterMatrix, ThreatModel
from app.providers.pokepaste import parse_pokepaste
from app.providers.registry import get_provider
from app.refs.store import get_store as _get_store


async def load_teams(analyze: AnalyzeRequest) -> list[Team]:
    store = _get_store()

    if analyze.pastes:
        teams = [
            parse_pokepaste(raw, source_url="pasted", resolve_name=store.resolve_name)
            for raw in analyze.pastes
        ]
        return [t for t in teams if t.pokemon]

    if analyze.team_urls:
        async with httpx.AsyncClient(follow_redirects=True, verify=False, timeout=60) as hc:
            async def _load(url: str) -> Team | None:
                try:
                    r = await hc.get(url, headers={"User-Agent": "Mozilla/5.0"})
                    r.raise_for_status()
                    team = parse_pokepaste(r.text, source_url=url, resolve_name=store.resolve_name)
                    return team if team.pokemon else None
                except Exception:
                    return None

            teams = await asyncio.gather(*(_load(u) for u in analyze.team_urls))
        return [t for t in teams if t is not None]

    provider = get_provider(analyze.provider)
    teams = await provider.list_top_teams(
        regulation=analyze.regulation_id,
        date_range=analyze.date_range,
        limit=analyze.num_teams,
    )
    return teams


async def build_context(analyze: AnalyzeRequest) -> tuple[list[Team], ThreatModel, CounterMatrix]:
    teams = await load_teams(analyze)
    if not teams:
        raise ValueError("no teams loaded — check the provider or team URLs")
    threat_model = build_threat_model(
        teams, analyze.regulation_id, analyze.date_range, top_threats=analyze.top_threats
    )
    from app.engine.roster import build_roster_pool

    pool = build_roster_pool()
    usage = {
        t.set_frequency.pokemon.display_name: t.set_frequency.usage_percent
        for t in threat_model.threats
    }
    matrix = build_counter_matrix(threat_model.threats, pool, usage=usage)
    return teams, threat_model, matrix