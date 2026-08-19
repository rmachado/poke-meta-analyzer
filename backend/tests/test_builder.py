import asyncio

import pytest

from app.builders.llm_builder import LLMTeamBuilder
from app.config import get_settings
from app.engine.legality import LegalValidator
from app.models.threat import CounterMatrix, ThreatModel

VALID_TEAM = {
    "title": "Sand Core",
    "archetype_label": "Sand Balance",
    "pokemon": [
        {"name": "Tyranitar", "item": "Assault Vest", "ability": "Sand Stream",
         "nature": "Adamant", "evs": {"hp": 252, "atk": 252},
         "moves": ["Rock Slide", "Crunch", "Protect"]},
        {"name": "Excadrill", "item": "Life Orb", "ability": "Sand Rush",
         "nature": "Jolly", "evs": {"atk": 252, "spe": 252, "hp": 4},
         "moves": ["Earthquake", "Iron Head", "Rock Slide", "Protect"]},
        {"name": "Floette", "item": "Floettite", "ability": "Flower Veil",
         "nature": "Modest", "evs": {"hp": 252, "spa": 252},
         "moves": ["Moonblast", "Light of Ruin", "Dazzling Gleam", "Protect"]},
        {"name": "Kingambit", "item": "Black Glasses", "ability": "Defiant",
         "nature": "Adamant", "evs": {"hp": 252, "atk": 252},
         "moves": ["Kowtow Cleave", "Sucker Punch", "Iron Head", "Protect"]},
        {"name": "Whimsicott", "item": "Focus Sash", "ability": "Prankster",
         "nature": "Timid", "evs": {"hp": 4, "spe": 252, "spa": 252},
         "moves": ["Tailwind", "Moonblast", "Encore", "Protect"]},
        {"name": "Milotic", "item": "Sitrus Berry", "ability": "Competitive",
         "nature": "Bold", "evs": {"hp": 252, "def": 252},
         "moves": ["Scald", "Ice Beam", "Recover", "Protect"]},
    ],
    "how_to_pilot": "Set sand, sweep with Drill.",
    "suggested_leads": [["Tyranitar", "Excadrill"]],
    "key_interactions": ["sand speed", "rock slide spread"],
    "good_against": [],
    "weaknesses": ["rain", "water spam"],
}


class FakeLLM:
    def __init__(self, response=None):
        self.calls = 0
        self.titlen = 0
        self.response = response

    async def complete(self, system, messages, **kw):
        self.calls += 1
        max_tokens = kw.get("max_tokens")
        assert max_tokens is not None and max_tokens <= int(get_settings().llm_max_tokens)
        if self.response is not None:
            return self.response
        self.titlen += 1
        team = json_copy(VALID_TEAM)
        team["title"] = f"Sand Core {self.titlen}"
        return {"teams": [team]}


def json_copy(obj):
    return __import__("json").loads(__import__("json").dumps(obj))


def _req(n, targets=None):
    return type(
        "R", (), {"regulation_id": "m-b", "num_teams": n, "targets": targets or [], "extra_instructions": ""}
    )


async def _run(monkeypatch, n, targets=None):
    builder = LLMTeamBuilder()
    fake = FakeLLM()
    monkeypatch.setattr("app.builders.llm_builder.get_llm_client", lambda: fake)
    req = _req(n, targets)
    tm = ThreatModel(regulation_id="m-b", date_range="", threats=[], archetypes=[])
    cm = CounterMatrix(entries=[])
    logs = []
    streamed = []
    teams = await builder.build(
        tm, cm, req, progress=logs.append, on_team=streamed.append
    )
    return teams, fake.calls, logs, streamed


def test_parallel_one_call_per_team(monkeypatch):
    teams, calls, _, _ = asyncio.run(_run(monkeypatch, 4))
    assert len(teams) == 4
    assert calls == 4  # exactly one LLM call per requested team


def test_single_team_single_call(monkeypatch):
    teams, calls, _, _ = asyncio.run(_run(monkeypatch, 1))
    assert len(teams) == 1
    assert calls == 1


def test_all_generated_teams_are_legal(monkeypatch):
    teams, _, _, _ = asyncio.run(_run(monkeypatch, 3))
    v = LegalValidator("m-b")
    for t in teams:
        assert v.team_issues(t.team) == []
        for p in t.team.pokemon:
            assert len(p.moves) >= 1


def test_progress_events_emitted(monkeypatch):
    _, calls, logs, _ = asyncio.run(_run(monkeypatch, 2))
    assert any("LLM: building" in m for m in logs)
    assert calls == 2


def test_teams_stream_as_they_arrive(monkeypatch):
    # every accepted team must be emitted via on_team immediately
    teams, calls, _, streamed = asyncio.run(_run(monkeypatch, 3))
    assert len(streamed) == len(teams) == 3
    assert {t["title"] for t in streamed} == {t.title for t in teams}


def test_playstyle_request_is_hint_only(monkeypatch):
    # the deterministic playstyle gate was removed: targets are passed as hints
    # to the prompt, never enforced/rejected — the builder does one parallel
    # pass and returns whatever legal teams come back
    teams, calls, logs, streamed = asyncio.run(_run(monkeypatch, 2, targets=["rain"]))
    assert len(teams) == 2
    assert len(streamed) >= 2
    assert calls == 2  # exactly one call per team, no retry rounds for styles
    assert not any("Still missing playstyles" in m for m in logs)