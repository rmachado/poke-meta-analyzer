"""Tests for the Pikalytics provider (markdown parsing, no network)."""
import asyncio

from app.models.domain import Team
from app.providers.pikalytics import (
    PikalyticsProvider,
    common_set_for,
    parse_pct_list,
    parse_pokemon_doc,
    parse_recent_teams,
    parse_spread,
    parse_top_pokemon,
    parse_usage_percent,
    to_our_name,
)

MON = """
# Garchomp - Best Builds, Moves and Teams

| Property | Value |
|----------|-------|
| **Format** | gen9championsvgc2026regmb |
| **Usage** | 41% |

## Common Moves
- **Earthquake**: 90.794%
- **Protect**: 61.940%
- **Other**: 11.052%

## Common Abilities
- **Rough Skin**: 97.838%

## Common Items
- **Life Orb**: 51.5%
- **Sitrus Berry**: 13.6%

## Common Teammates
- **Whimsicott**: 28.5%

## FAQ for Garchomp

### What is the most common EV Spread and Nature for Garchomp?
The top build for Garchomp features a **** nature with an EV spread of `2/32/0/0/0/32`. This configuration accounts for 32.7% of competitive builds.
"""

INDEX = """
# Pokemon Champions VGC 2026 Reg M-B

## Recent Top Teams

| Rank | Author | Record | Tournament | Pokemon |
|------|--------|--------|------------|---------|
| 1 | shaikhvgc786 | 13-2 | Maddo's Cup #10 \\| 100€ for the Winner \\| Reg M-B | Raichu-Mega-Y, Farigiraf, Mawile-Mega, Garchomp, Vivillon, Torkoal |
| 2 | AyushXD | 13-2 | Plain Tourney | Gengar-Mega, Archaludon |

## Best 50 Pokemon by Usage

| Rank | Pokemon | Usage % | Win Rate | Record | Web Page | AI Data |
|------|---------|---------|----------|--------|----------|----------|
| 1 | **Garchomp** | N/A% | 48.05% | 10833-11714-41 | [View](x) | [AI](y) |
| 2 | **Sinistcha** | N/A% | 48.584% | 8116-8590-29 | [View](x) | [AI](y) |
"""


def test_to_our_name():
    assert to_our_name("Charizard-Mega-Y") == "Mega Charizard Y"
    assert to_our_name("Gengar-Mega") == "Mega Gengar"
    assert to_our_name("Raichu-Mega-Y") == "Mega Raichu Y"
    assert to_our_name("Rotom-Wash") == "Rotom-Wash"
    assert to_our_name("Tyranitar-Mega") == "Mega Tyranitar"


def test_parse_usage_percent():
    assert parse_usage_percent(MON) == 41.0


def test_parse_pct_list():
    assert parse_pct_list("""- **A**: 50.0%
- **B**: 25.5%
- **Other**: 5.0%""") == {"A": 50.0, "B": 25.5}


def test_parse_spread():
    assert parse_spread(MON) == {"evs": "2/32/0/0/0/32", "percent": 32.7}


def test_parse_pokemon_doc():
    rec = parse_pokemon_doc(MON)
    assert rec["usage_percent"] == 41.0
    assert rec["moves"] == {"Earthquake": 90.794, "Protect": 61.94}
    assert rec["abilities"] == {"Rough Skin": 97.838}
    assert rec["items"]["Life Orb"] == 51.5
    assert rec["spread"]["evs"] == "2/32/0/0/0/32"


def test_parse_recent_teams_unescapes_pipes():
    rows = parse_recent_teams(INDEX)
    assert len(rows) == 2
    first = rows[0]
    assert first["author"] == "shaikhvgc786"
    assert first["record"] == "13-2"
    assert first["tournament"] == "Maddo's Cup #10 | 100€ for the Winner | Reg M-B"
    assert first["pokemon"] == [
        "Mega Raichu Y", "Farigiraf", "Mega Mawile", "Garchomp", "Vivillon", "Torkoal",
    ]
    assert rows[1]["pokemon"] == ["Mega Gengar", "Archaludon"]


def test_parse_top_pokemon():
    rows = parse_top_pokemon(INDEX)
    assert [r["name"] for r in rows] == ["Garchomp", "Sinistcha"]
    assert rows[0]["rank"] == 1


def test_common_set_for_uses_usage(monkeypatch):
    monkeypatch.setattr(
        "app.providers.pikalytics.usage_for",
        lambda name: {
            "moves": {"Earthquake": 90.0, "Protect": 70.0, "Rock Slide": 80.0, "Dragon Claw": 60.0, "Swords Dance": 5.0},
            "abilities": {"Rough Skin": 98.0},
            "items": {"Life Orb": 51.5},
        },
    )
    p = common_set_for("Garchomp")
    assert p.ability == "Rough Skin"
    assert p.item == "Life Orb"
    assert p.moves == ["Earthquake", "Rock Slide", "Protect", "Dragon Claw"]


def test_common_set_for_unknown_is_empty(monkeypatch):
    monkeypatch.setattr("app.providers.pikalytics.usage_for", lambda name: None)
    p = common_set_for("SomeMon")
    assert p.item == "" and p.ability == "" and p.moves == []


def _amarkdown(text):
    """Return an async _fetch_markdown fake returning ``text`` for any path."""

    async def _fake(path):
        return text

    return _fake


def test_list_top_teams(monkeypatch):
    prov = PikalyticsProvider()
    monkeypatch.setattr(prov, "_fetch_markdown", _amarkdown(INDEX))
    monkeypatch.setattr(
        "app.providers.pikalytics.usage_for",
        lambda name: {"moves": {"Earthquake": 90.0}, "abilities": {"Rough Skin": 98.0}, "items": {"Life Orb": 51.5}},
    )
    teams = asyncio.run(prov.list_top_teams("m-b", "", limit=5))
    assert isinstance(teams[0], Team)
    assert teams[0].name == "shaikhvgc786"
    assert teams[0].record == "13-2"
    assert [p.name for p in teams[0].pokemon] == [
        "Mega Raichu Y", "Farigiraf", "Mega Mawile", "Garchomp", "Vivillon", "Torkoal",
    ]
    assert teams[0].pokemon[3].item == "Life Orb"  # Garchomp enriched


def test_get_usage(monkeypatch):
    prov = PikalyticsProvider()
    monkeypatch.setattr(prov, "_fetch_markdown", _amarkdown(MON))
    prof = asyncio.run(prov.get_usage("Garchomp", "m-b", ""))
    assert prof.name == "Garchomp"
    assert prof.usage_percent == 41.0
    assert prof.moves["Earthquake"] == 90.794
    assert prof.spreads == [{"evs": "2/32/0/0/0/32", "percent": 32.7}]