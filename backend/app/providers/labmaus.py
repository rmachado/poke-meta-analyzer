"""LabMaus provider.

Data source: https://labmaus.net (VGC tournament analysis).
Usage: top teams grouped by composition, per-Pokémon usage + set frequency.
EV spreads are NOT exposed by these endpoints; the builder falls back to
meta spreads / calc benchmarks (see app.builders).
"""
from __future__ import annotations

import logging
from typing import Optional

from app.models.domain import Pokemon, Team, UsageProfile
from app.providers.base import MetaProvider
from app.providers.http import client
from app.providers.pokepaste import parse_pokepaste
from app.refs.store import get_store

log = logging.getLogger(__name__)

API = "https://labmaus.net/api"
HEADERS = {
    "Origin": "https://labmaus.net",
    "Referer": "https://labmaus.net/",
    "User-Agent": "Mozilla/5.0",
}

# base id -> mega stone (from observed meta sets); the parse step attaches
# is_mega=True when a mega stone is equipped.
_MEGA_ITEMS = {
    "Charizardite X", "Charizardite Y", "Blastoisinite", "Beedrillite",
    "Pidgeotite", "Alakazite", "Mawilite", "Gengarite", "Kangaskhanite",
    "Pinsirite", "Gyaradosite", "Aerodactylite", "Slowbronite", "Steelixite",
    "Scizorite", "Heracronite", "Houndoominite", "Tyranitarite", "Sceptilite",
    "Blazikenite", "Swampertite", "Gardevoirite", "Sablenite", "Aggronite",
    "Medichamite", "Manectite", "Sharpedonite", "Cameruptite", "Altarianite",
    "Banettite", "Absolite", "Glalitite", "Metagrossite", "Lopunnite",
    "Garchompite", "Lucarionite", "Abomasite", "Galladite", "Audinite",
    "Venusaurite", "Floettite", "Staraptite", "Froslassite", "Scovillainite",
    "Excadrillite", "Glimmoraite", "Delphoxite", "Dragoniteite", "Raichunite X",
    "Raichunite Y", "Skarmorite", "Clefablite", "Meganiumite", "Feraligatrite",
    "Ampharosite", "Victreebelite", "Starmite", "Chimechite", "Drampite",
    "Crabominablite", "Falinkite", "Meowsticite", "Malamarite", "Barbaraclite",
    "Dragalgeite", "Hawluchite", "Greninite", "Pyroarite", "Chesnaughtite",
    "Emboarite", "Scolipedite", "Scraftite", "Eelektrossite", "Chandelurite",
    "Golurkite",
}


class LabMausProvider(MetaProvider):
    id = "labmaus"
    name = "LabMaus (live tournament stats)"

    # ------------------------------------------------------------- helpers
    async def _build_team_from_paste(self, hc, url: str, meta: dict) -> Optional[Team]:
        try:
            r = await hc.get(url, headers={"User-Agent": "Mozilla/5.0"})
            r.raise_for_status()
            team = parse_pokepaste(r.text, source_url=url, resolve_name=get_store().resolve_name)
            team.name = meta.get("name", "")
            team.record = meta.get("record", "")
            team.placement = meta.get("placement", 0)
            team.source_provider = self.id
            team.source_url = url
            return team if len(team.pokemon) >= 4 else None
        except Exception as e:
            log.warning("failed to fetch team %s: %s", url, e)
            return None

    # -------------------------------------------------------------- teams
    async def list_top_teams(
        self, regulation: str, date_range: str, limit: int = 30
    ) -> list[Team]:
        async with client() as hc:
            params = {"language": "en"}
            if date_range:
                params["date_range"] = date_range
            r = await hc.get(f"{API}/top_teams", params=params, headers=HEADERS)
            r.raise_for_status()
            data = r.json()

            # Only full 6-mon compositions; for each composition variant pick the
            # single best team (they all share the same 6 mons). Keep the groups
            # sorted by aggregate score so the best compositions come first.
            best_per_group: list[dict] = []
            for comp in data:
                if comp.get("composition") != 6:
                    continue
                for group in comp.get("teams", []):
                    variants = [
                        it for it in group.get("teams", []) if it.get("team_url")
                    ]
                    if not variants:
                        continue
                    best = max(
                        variants,
                        key=lambda it: (it.get("score", 0), it.get("record", "")),
                    )
                    best["_group_score"] = group.get("score", 0)
                    best_per_group.append(best)

            best_per_group.sort(key=lambda g: g.get("_group_score", 0), reverse=True)
            items = [(g.get("team_url"), g) for g in best_per_group]
            items = items[: max(30, limit * 2)]

            import asyncio

            sem = asyncio.Semaphore(10)

            async def _fetch(url: str, meta: dict):
                async with sem:
                    return await self._build_team_from_paste(hc, url, meta)

            results = await asyncio.gather(
                *(_fetch(url, meta) for url, meta in items)
            )

        # preserve group-score ordering; drop fetch failures
        teams = [t for t in results if t is not None]
        return teams[:limit]

    # ------------------------------------------------------------- usage
    async def get_usage(
        self, pokemon_id: str, regulation: str, date_range: str
    ) -> Optional[UsageProfile]:
        async with client() as hc:
            params = {"pokemon_id": pokemon_id, "language": "en"}
            if date_range:
                params["date_range"] = date_range
            r = await hc.get(f"{API}/pokemon_details", params=params, headers=HEADERS)
            if r.status_code != 200:
                return None
            data = r.json()

        def _latest_usage(series) -> float:
            # aggregate per-tournament usage percentages -> overall average
            vals = []

            def _as_float(v) -> float | None:
                if isinstance(v, (int, float)):
                    return float(v)
                if isinstance(v, str):
                    try:
                        return float(v)
                    except ValueError:
                        return None
                return None

            for node in series or []:
                u = node.get("usage")
                v = _as_float(u)
                if v is not None:
                    vals.append(v)
                elif isinstance(u, list):
                    vals.extend(x for x in (_as_float(i.get("usage")) for i in u) if x is not None)
            return round(sum(vals) / len(vals), 2) if vals else 0.0

        def _freq(d: dict, top: int = 8) -> dict[str, float]:
            out: dict[str, float] = {}
            for node in (d or {}).get("graph_data", []) or []:
                name = node.get("name")
                usage = _latest_usage([node])
                if name and name not in out:
                    out[name] = usage
            return dict(sorted(out.items(), key=lambda kv: -kv[1])[:top])
        store = get_store()
        name = store.pokemon_names.get(store.resolve_name(pokemon_id)["name"].lower() if store.resolve_name(pokemon_id) else "", {}).get("name", "") or pokemon_id
        stats = data.get("stats", {})
        stats_int = {k: int(v) for k, v in stats.items()} if isinstance(stats, dict) else {}
        return UsageProfile(
            pokemon_id=pokemon_id,
            name=name,
            usage_percent=_latest_usage(data.get("usage")),
            abilities=_freq(data.get("abilities")),
            items=_freq(data.get("items")),
            moves=_freq(data.get("moves")),
            teammates=_freq(data.get("teammates")),
        )

    # ------------------------------------------------------------ pastes
    def parse_paste(self, raw: str, source_url: str = "") -> Team:
        return parse_pokepaste(raw, source_url=source_url, resolve_name=get_store().resolve_name)

    # ------------------------------------------------------------ refs
    async def list_pokemon(self) -> list[dict]:
        async with client() as hc:
            r = await hc.get(f"{API}/all_vgc_pokemon", params={"language": "en"}, headers=HEADERS)
            r.raise_for_status()
            return r.json()
