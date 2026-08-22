"""Pikalytics provider.

Data source: https://pikalytics.com/ai/pokedex (public markdown dataset).

Pikalytics exposes per-Pokémon usage stats (moves / abilities / items / EV
spread / teammates with usage %) plus featured teams. ``fetch_usage_snapshot``
pulls the top meta Pokémon and is meant to be run UPFRONT by
``scripts/snapshot_pikalytics.py`` into ``data/refs/pikalytics_usage.json``;
``list_top_teams`` then rebuilds teams from the index's recent top teams,
enriching each Pokémon with its most-common set from that snapshot.
"""
from __future__ import annotations

import asyncio
import json
import logging
import re
from typing import Optional

from app.config import REFS_DIR, get_settings
from app.models.domain import Pokemon, Team, UsageProfile
from app.providers.base import MetaProvider
from app.providers.http import client
from app.providers.pokepaste import parse_pokepaste
from app.refs.pikalytics_usage import usage_for
from app.refs.store import get_store

log = logging.getLogger("pma.pikalytics")

BASE = "https://www.pikalytics.com"
AI_POKEDEX = f"{BASE}/ai/pokedex"
HEADERS = {"User-Agent": "Mozilla/5.0"}

# regulation id (lower) -> Pikalytics format code
_FORMATS = {
    "m-a": "gen9championsvgc2026regma",
    "m-b": "gen9championsvgc2026regmb",
}


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", (s or "").lower())


def to_our_name(name: str) -> str:
    """Convert a Pikalytics display name to this app's convention.

    'Charizard-Mega-Y' -> 'Mega Charizard Y', 'Gengar-Mega' -> 'Mega Gengar',
    'Raichu-Mega-Y' -> 'Mega Raichu Y'. Other forms pass through unchanged.
    """
    n = (name or "").strip()
    m = re.match(r"^(.*)-Mega-?([XY])?$", n, flags=re.I)
    if m:
        base, variant = m.group(1), (m.group(2) or "").strip()
        return "Mega " + " ".join(x for x in (base, variant) if x)
    return n


def to_pik_name(name: str) -> str:
    """Convert this app's display name to a Pikalytics slug name.

    'Mega Charizard Y' -> 'Charizard-Mega-Y', 'Mega Gyarados' -> 'Gyarados-Mega',
    'Rotom-Wash' -> 'Rotom-Wash'. Gender markers are stripped (Pikalytics tracks
    Basculegion as one species).
    """
    n = re.sub(r"[♂♀]", "", name or "").strip()
    m = re.match(r"^Mega\s+(.+?)(?:\s+([XY]))?$", n)
    if m:
        base, variant = m.group(1), (m.group(2) or "")
        return f"{base}-Mega" + (f"-{variant}" if variant else "")
    return n


def _legal_roster_names() -> list[str]:
    """Every legal selectable Pokémon: base forms + megas + selectable forms."""
    data = json.loads((REFS_DIR / "champions_roster.json").read_text(encoding="utf-8"))
    store = get_store()
    names = [r["name"] for r in data.get("available", [])]
    names += [r["name"] for r in data.get("mega_forms", [])]
    for _base, forms in store.selectable_forms(names).items():
        names += [f["name"] for f in forms]
    return names


def _section(doc: str, title: str) -> str:
    """Extract the body of a ``## <title>`` section (until the next ``## ``)."""
    lines: list[str] = []
    active = False
    for line in doc.splitlines():
        s = line.strip()
        if s.startswith("## "):
            active = s[3:].strip() == title
            continue
        if active:
            lines.append(s)
    return "\n".join(lines)


def parse_usage_percent(doc: str) -> float:
    m = re.search(r"\*\*Usage\*\*\s*\|\s*([\d.]+)%", doc)
    return float(m.group(1)) if m else 0.0


def parse_pct_list(text: str) -> dict[str, float]:
    """Parse ``- **Name**: 12.3%`` lines (skip 'Other')."""
    out: dict[str, float] = {}
    for line in text.splitlines():
        m = re.match(r"^- \*\*(.+?)\*\*:\s*([\d.]+)%", line.strip())
        if m:
            name = m.group(1).strip()
            if name.lower() == "other":
                continue
            out[name] = float(m.group(2))
    return out


def parse_spread(doc: str) -> dict:
    """Parse the FAQ EV-spread answer into {evs, nature, percent}."""
    text = _section(doc, "FAQ") or doc
    evs = re.search(r"EV spread of `([^`]+)`", text)
    pct = re.search(r"accounts for ([\d.]+)% of competitive builds", text)
    nature = re.search(r"features a ([A-Za-z]+) nature", text)
    out: dict = {}
    if evs:
        out["evs"] = evs.group(1)
    if pct:
        out["percent"] = float(pct.group(1))
    if nature:
        out["nature"] = nature.group(1)
    return out


def parse_pokemon_doc(doc: str) -> dict:
    """Parse a per-Pokémon markdown page into a usage record."""
    return {
        "usage_percent": parse_usage_percent(doc),
        "moves": parse_pct_list(_section(doc, "Common Moves")),
        "abilities": parse_pct_list(_section(doc, "Common Abilities")),
        "items": parse_pct_list(_section(doc, "Common Items")),
        "teammates": parse_pct_list(_section(doc, "Common Teammates")),
        "spread": parse_spread(doc),
    }


def parse_recent_teams(index_doc: str) -> list[dict]:
    """Parse the '## Recent Top Teams' table into {author, record, tournament, pokemon}.

    Tournament names contain escaped pipes (``\\|``); split on unescaped ``|``
    only, then unescape inside the tournament cell.
    """
    rows = []
    in_table = False
    for line in index_doc.splitlines():
        s = line.strip()
        if s.startswith("## "):
            in_table = s[3:].strip() == "Recent Top Teams"
            continue
        if not in_table or not s.startswith("|"):
            continue
        cells = [c.strip() for c in re.split(r"(?<!\\)\|", s.strip("|"))]
        if len(cells) < 5 or not cells[0].isdigit():
            continue
        _rank, author, record, tournament, pokemon = cells[:5]
        tournament = tournament.replace("\\|", "|")
        names = [to_our_name(p.strip()) for p in pokemon.split(",") if p.strip()]
        rows.append(
            {"author": author.strip(), "record": record.strip(),
             "tournament": tournament.strip(), "pokemon": names}
        )
    return rows


def parse_top_pokemon(index_doc: str) -> list[dict]:
    """Parse the '## Best 50 Pokemon by Usage' table into [{rank, name}]."""
    rows = []
    in_table = False
    for line in index_doc.splitlines():
        s = line.strip()
        if s.startswith("## "):
            in_table = s[3:].strip() == "Best 50 Pokemon by Usage"
            continue
        if not in_table or not s.startswith("|"):
            continue
        # '| 1 | **Garchomp** | N/A% | 48.05% | ... | [View](..) | [AI](..) |'
        cells = [c.strip() for c in s.strip("|").split("|")]
        if len(cells) < 2 or not cells[0].isdigit():
            continue
        name = re.sub(r"^\*\*|\*\*$", "", cells[1])
        if name and name.lower() != "pokemon":
            rows.append({"rank": int(cells[0]), "name": to_our_name(name)})
    return rows


def common_set_for(name: str) -> Pokemon:
    """Build a Pokémon with its most-common set from the usage snapshot."""
    store = get_store()
    rec = usage_for(name)
    p = Pokemon(name=name, is_mega=name.lower().startswith("mega "))
    info = store.resolve_name(name)
    if info:
        p.id = info.get("id", "")
        if not p.types:
            p.types = list(info.get("types", []))
    if not rec:
        return p
    if rec.get("abilities"):
        p.ability = max(rec["abilities"], key=rec["abilities"].get)
    if rec.get("items"):
        p.item = max(rec["items"], key=rec["items"].get)
    moves = [m for m, _ in sorted(rec.get("moves", {}).items(), key=lambda kv: -kv[1])]
    p.moves = moves[:4]
    return p


class PikalyticsProvider(MetaProvider):
    id = "pikalytics"
    name = "Pikalytics (usage stats + featured teams)"

    # ------------------------------------------------------------- helpers
    @staticmethod
    def _format(regulation: str) -> str:
        key = (regulation or "").strip().lower()
        return _FORMATS.get(key, "gen9championsvgc2026regmb")

    async def _fetch_markdown(self, path: str) -> str:
        async with client() as hc:
            r = await hc.get(f"{BASE}{path}", headers=HEADERS)
            if r.status_code != 200:
                raise RuntimeError(f"Pikalytics {r.status_code} for {path}")
            return r.text

    # -------------------------------------------------------------- usage
    async def get_usage(
        self, pokemon_id: str, regulation: str, date_range: str
    ) -> Optional[UsageProfile]:
        store = get_store()
        info = store.resolve_name(pokemon_id) or {}
        name = info.get("name") or pokemon_id
        slug = re.sub(r"[^a-zA-Z0-9-]+", "-", to_pik_name(name)).strip("-")
        try:
            doc = await self._fetch_markdown(f"/ai/pokedex/{self._format(regulation)}/{slug}")
        except Exception as e:
            log.warning("pikalytics get_usage %s failed: %s", name, e)
            return None
        rec = parse_pokemon_doc(doc)
        return UsageProfile(
            pokemon_id=info.get("id", ""),
            name=name,
            types=info.get("types", []) if info else [],
            usage_percent=rec["usage_percent"],
            abilities=rec["abilities"],
            items=rec["items"],
            moves=rec["moves"],
            teammates=rec["teammates"],
            spreads=[rec["spread"]] if rec["spread"] else [],
        )

    # -------------------------------------------------------------- teams
    async def list_top_teams(
        self, regulation: str, date_range: str, limit: int = 30
    ) -> list[Team]:
        fmt = self._format(regulation)
        index = await self._fetch_markdown(f"/ai/pokedex/{fmt}")
        rows = parse_recent_teams(index)
        teams: list[Team] = []
        seen: set[str] = set()
        for row in rows[: max(30, limit * 3)]:
            key = tuple(sorted(row["pokemon"]))
            if not key or key in seen:
                continue
            seen.add(key)
            team = Team(
                name=row["author"],
                record=row["record"],
                source_provider=self.id,
                source_url=f"{BASE}/pokedex/{fmt}",
                pokemon=[common_set_for(n) for n in row["pokemon"]],
            )
            if len(team.pokemon) >= 4:
                teams.append(team)
            if len(teams) >= limit:
                break
        return teams

    # ------------------------------------------------------------ pastes
    def parse_paste(self, raw: str, source_url: str = "") -> Team:
        return parse_pokepaste(raw, source_url=source_url, resolve_name=get_store().resolve_name)

    # ------------------------------------------------------------ refs
    async def list_pokemon(self) -> list[dict]:
        fmt = self._format(get_settings().default_regulation)
        index = await self._fetch_markdown(f"/ai/pokedex/{fmt}")
        return [
            {"id": "", "name": r["name"]} for r in parse_top_pokemon(index)
        ]

    # ------------------------------------------------------------ snapshot
    async def fetch_usage_snapshot(
        self, regulation: str, limit: int | None = None
    ) -> dict:
        """Fetch per-Pokémon usage records for EVERY legal Pokémon.

        Enumerates the full legal roster (base + mega + selectable forms) plus
        the meta top list, fetches each Pikalytics page and returns records
        keyed by THIS app's display name. ``limit`` optionally caps the number
        of species (for quick tests); by default the whole roster is fetched.
        Species with no Pikalytics data (404 or no move usage) are skipped.
        """
        fmt = self._format(regulation)
        store = get_store()
        index = await self._fetch_markdown(f"/ai/pokedex/{fmt}")
        top = [r["name"] for r in parse_top_pokemon(index)]
        names = sorted(set(top) | set(_legal_roster_names()))
        if limit:
            names = names[: int(limit)]
        log.info("fetching Pikalytics usage for %d species (%s)", len(names), fmt)
        sem = asyncio.Semaphore(8)

        async def _one(name: str) -> tuple[str, dict]:
            slug = re.sub(r"[^a-zA-Z0-9-]+", "-", to_pik_name(name)).strip("-")
            async with sem:
                try:
                    doc = await self._fetch_markdown(f"/ai/pokedex/{fmt}/{slug}")
                except Exception as e:
                    log.debug("pikalytics snapshot %s skipped: %s", name, e)
                    return name, {}
            rec = parse_pokemon_doc(doc)
            if not rec["moves"]:
                return name, {}
            info = store.resolve_name(name) or {}
            rec["id"] = info.get("id", "")
            return name, rec

        results = await asyncio.gather(*(_one(n) for n in names))
        out = {n: r for n, r in results if r}
        log.info("pikalytics snapshot: %d/%d species with usage", len(out), len(names))
        return out