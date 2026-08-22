"""Tests for the deterministic tool layer (registry + individual tools)."""
import json

from app.models.domain import Pokemon, SetFrequency
from app.models.threat import MetaThreat, ThreatModel
from app.tools import ToolContext, execute, get_tools, make_executor, tool_schemas
from app.tools.registry import execute as raw_execute

from test_builder import VALID_TEAM, json_copy


def _ctx(threats=()):
    tm = None
    if threats:
        tm = ThreatModel(regulation_id="m-b", threats=list(threats))
    return ToolContext(regulation_id="m-b", threat_model=tm)


def _threat(name, moves, **kw):
    return MetaThreat(
        set_frequency=SetFrequency(
            pokemon=Pokemon(name=name, moves=moves, **kw), usage_percent=10.0
        ),
        teams_used_on=3,
    )


# ---------------------------------------------------------------- registry
def test_tool_schemas_openai_format():
    schemas = tool_schemas()
    assert len(schemas) == len(get_tools())
    for s in schemas:
        assert s["type"] == "function"
        fn = s["function"]
        assert fn["name"] and fn["description"] and fn["parameters"]["type"] == "object"


def test_execute_unknown_tool_returns_error():
    r = execute(_ctx(), "nope", {})
    assert "unknown tool" in r["error"]


def test_execute_parses_string_arguments():
    r = execute(_ctx(), "species_info", '{"name": "Gyarados"}')
    assert r["base_name"] == "Gyarados"


def test_make_executor_is_async():
    import asyncio

    async def go():
        return await make_executor(_ctx())("species_info", {"name": "Gyarados"})

    r = asyncio.run(go())
    assert r["resolved_name"] == "Gyarados"


def test_execute_returns_error_not_raise():
    r = execute(_ctx(), "calc_damage", {"attacker": {}, "defender": {}, "move": "X"})
    assert isinstance(r, dict) and ("error" in r)


# ---------------------------------------------------------------- legality
def test_species_info_base():
    r = execute(_ctx(), "species_info", {"name": "Tyranitar"})
    assert r["base_name"] == "Tyranitar"
    assert r["is_mega"] is False
    assert "Dark" in r["types"] and "Rock" in r["types"]
    assert r["mega_stone"] == "Tyranitarite"
    assert r["base_stats"]["hp"] == 100


def test_species_info_mega_lists_base_abilities():
    # convention: a Mega is written with its BASE ability (Gyarados -> Intimidate)
    r = execute(_ctx(), "species_info", {"name": "Mega Gyarados"})
    assert r["is_mega"] is True
    assert "Intimidate" in r["abilities"]
    assert r["mega_stone"] == "Gyaradosite"


def test_species_info_forms():
    r = execute(_ctx(), "species_info", {"name": "Rotom"})
    assert any("Rotom-Wash" in f for f in r["forms"])


def test_list_legal_moves():
    # default caps at a lean 40 so tool results don't balloon the conversation
    r = execute(_ctx(), "list_legal_moves", {"species": "Conkeldurr"})
    assert len(r["moves"]) <= 40
    assert r["truncated"] is True
    # requesting the full pool returns the real learnset (power-sorted)
    full = execute(_ctx(), "list_legal_moves", {"species": "Conkeldurr", "limit": 100})
    names = {m["name"] for m in full["moves"]}
    assert "Mach Punch" in names and "Drain Punch" in names
    assert "Fissure" not in names  # OHKO move is not in Conkeldurr's learnset
    assert full["count"] == len(names)


def test_list_legal_abilities():
    r = execute(_ctx(), "list_legal_abilities", {"species": "Mega Gyarados"})
    assert "Intimidate" in r["abilities"]  # base ability, not Mold Breaker


def test_list_legal_items_mega_stone():
    r = execute(_ctx(), "list_legal_items", {"species": "Tyranitar"})
    assert r["mega_stone"] == "Tyranitarite"


def test_check_legality_flags_illegal_move():
    team = json_copy(VALID_TEAM)
    team["pokemon"][0]["moves"] = ["Will-O-Wisp", "Protect"]  # illegal for Tyranitar
    r = execute(_ctx(), "check_legality", {"team": team})
    assert any("Will-O-Wisp" in i for i in r["issues"])


def test_check_legality_accepts_legal_team():
    team = json_copy(VALID_TEAM)
    r = execute(_ctx(), "check_legality", {"team": team})
    assert r["issues"] == []


def test_search_roster_by_type_and_speed():
    r = execute(_ctx(), "search_roster", {"types": ["Water"], "min_spe": 120, "limit": 5})
    assert r["count"] >= 1
    assert all("Water" in m["types"] for m in r["results"])
    assert all(m["base_stats"]["spe"] >= 120 for m in r["results"])


def test_list_legal_moves_usage_ranked(monkeypatch):
    # with a Pikalytics usage snapshot, list_legal_moves surfaces the actually
    # used meta moves FIRST (ranked by usage) and tags each with usage %
    import app.tools.legality_tools as lt

    monkeypatch.setattr(
        lt, "usage_moves",
        lambda name: {"Earthquake": 80.0, "Protect": 70.0, "Dragon Claw": 60.0},
    )
    r = execute(_ctx(), "list_legal_moves", {"species": "Garchomp", "limit": 10})
    names = [m["name"] for m in r["moves"]]
    assert names[0] == "Earthquake"
    assert "Protect" in names[:3] and "Dragon Claw" in names[:3]
    assert r["usage_source"] == "pikalytics"
    eq = next(m for m in r["moves"] if m["name"] == "Earthquake")
    assert eq["usage_percent"] == 80.0


def test_list_legal_moves_without_usage(monkeypatch):
    import app.tools.legality_tools as lt

    monkeypatch.setattr(lt, "usage_moves", lambda name: {})
    r = execute(_ctx(), "list_legal_moves", {"species": "Garchomp", "limit": 10})
    assert r["usage_source"] == ""
    assert all(m["usage_percent"] == 0.0 for m in r["moves"])


# ---------------------------------------------------------------- calcs
def test_calc_damage_super_effective():
    r = execute(
        _ctx(),
        "calc_damage",
        {
            "attacker": {"name": "Mega Floette", "item": "Floettite", "ability": "Fairy Aura",
                         "nature": "Modest", "evs": {"spa": 252}, "moves": ["Moonblast"]},
            "defender": {"name": "Garchomp", "item": "Life Orb", "nature": "Jolly",
                         "evs": {"hp": 4, "spe": 252}},
            "move": "Moonblast",
        },
    )
    assert r["effectiveness"] == 2.0
    assert r["ko"] == "OHKO"
    assert 0 < r["min_pct"] <= r["max_pct"] <= 100 or r["min_pct"] > 100


def test_calc_stats_ints():
    r = execute(_ctx(), "calc_stats", {"set": {"name": "Tyranitar", "nature": "Adamant",
                                               "evs": {"hp": 252, "atk": 252}}})
    assert all(isinstance(v, int) for v in r["stats"].values())
    assert r["stats"]["hp"] == 207


def test_speed_tier_comparisons():
    r = execute(
        _ctx(),
        "speed_tier",
        {
            "set": {"name": "Whimsicott", "nature": "Timid", "evs": {"spe": 252}},
            "opponents": [
                {"name": "Tyranitar", "nature": "Adamant", "evs": {"spe": 0}},
                {"name": "Greninja", "nature": "Timid", "evs": {"spe": 252}},
            ],
        },
    )
    rels = {c["name"]: c["relation"] for c in r["comparisons"]}
    assert rels["Tyranitar"] == "outspeeds"
    assert rels["Greninja"] == "slower"


def test_type_coverage():
    r = execute(
        _ctx(),
        "type_coverage",
        {
            "moves": ["Earthquake", "Ice Beam"],
            "defenders": [{"name": "Garchomp", "types": ["Dragon", "Ground"]}],
        },
    )
    d = r["defenders"][0]
    effs = {m["move"]: m["effectiveness"] for m in d["moves"]}
    assert effs["Ice Beam"] == 4.0  # 2x ice/dragon * 2x ice/ground
    assert effs["Earthquake"] == 1.0

    r2 = execute(
        _ctx(),
        "type_coverage",
        {"moves": ["Earthquake"], "defenders": [{"name": "Skarmory", "types": ["Steel", "Flying"]}]},
    )
    assert r2["defenders"][0]["moves"][0]["effectiveness"] == 0.0


# ---------------------------------------------------------------- meta
def test_matchup_profile_against_threat():
    tm = _ctx([_threat("Garchomp", ["Earthquake", "Rock Slide", "Protect"],
                       item="Life Orb", ability="Rough Skin", nature="Jolly",
                       evs={"atk": 252, "spe": 252, "hp": 4})])
    r = execute(
        tm,
        "matchup_profile",
        {"candidate": {"name": "Mega Floette", "item": "Floettite", "ability": "Fairy Aura",
                       "nature": "Modest", "evs": {"hp": 252, "spa": 252},
                       "moves": ["Moonblast", "Dazzling Gleam", "Protect"]}},
    )
    row = r["results"][0]
    assert row["ko"] == "OHKO"
    assert row["survives"] == "always"


def test_matchup_profile_requires_threat_model():
    r = execute(_ctx(), "matchup_profile", {"candidate": {"name": "Tyranitar"}})
    assert "error" in r


def test_find_counters():
    tm = _ctx([_threat("Garchomp", ["Earthquake", "Rock Slide", "Protect"],
                       item="Life Orb", ability="Rough Skin", nature="Jolly",
                       evs={"atk": 252, "spe": 252, "hp": 4})])
    r = execute(tm, "find_counters", {"threat": "Garchomp", "limit": 5})
    assert r["threat"] == "Garchomp"
    assert r["counters"]
    assert all("pokemon" in c for c in r["counters"])