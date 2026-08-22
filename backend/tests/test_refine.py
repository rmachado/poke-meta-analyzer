"""Tests for the refining chat service."""
import asyncio
import json

from app.models.report import ProposedTeam
from app.services.refine import RefineService

from test_builder import VALID_TEAM, json_copy


def _proposed():
    return ProposedTeam.model_validate(
        {
            "title": VALID_TEAM["title"],
            "archetype_label": VALID_TEAM["archetype_label"],
            "team": {"name": "", "pokemon": json_copy(VALID_TEAM["pokemon"])},
            "how_to_pilot": VALID_TEAM.get("how_to_pilot", ""),
            "suggested_leads": VALID_TEAM.get("suggested_leads", []),
            "key_interactions": VALID_TEAM.get("key_interactions", []),
            "good_against": VALID_TEAM.get("good_against", []),
            "weaknesses": VALID_TEAM.get("weaknesses", []),
        }
    )


class FakeLLM:
    def __init__(self, responses):
        self.calls = 0
        self.responses = responses
        self.prompts = []

    async def complete(self, system, messages, **kw):
        self.calls += 1
        self.prompts.append(messages[-1]["content"])
        return json_copy(self.responses[min(self.calls, len(self.responses)) - 1])


def _run(monkeypatch, llm, team=None, messages=(), message="Swap Milotic for Gyarados."):
    monkeypatch.setattr("app.services.refine.get_llm_client", lambda: llm)
    original = team or _proposed()
    return asyncio.run(
        RefineService().refine(original, list(messages), message, "m-b")
    ), original


def test_refine_returns_updated_team_and_reply(monkeypatch):
    updated = json_copy(VALID_TEAM)
    updated["pokemon"][5] = {"name": "Gyarados", "item": "Life Orb", "ability": "Intimidate",
                             "nature": "Jolly", "evs": {"hp": 4, "atk": 252, "spe": 252},
                             "moves": ["Waterfall", "Crunch", "Protect"]}
    llm = FakeLLM([{"reply": "Done — Milotic swapped for Gyarados.", "team": updated}])
    (team, reply), original = _run(monkeypatch, llm)
    assert llm.calls == 1
    names = {p.name for p in team.team.pokemon}
    assert "Gyarados" in names and "Milotic" not in names
    assert "Gyarados" in reply
    assert team.title == original.title


def test_refine_keeps_unrequested_pokemon(monkeypatch):
    # only the requested change should happen; the other five stay identical
    original = _proposed()
    updated = json_copy(VALID_TEAM)
    updated["pokemon"][0]["moves"] = ["Rock Slide", "Crunch", "Protect"]
    llm = FakeLLM([{"reply": "Swapped Protect for Rock Slide.", "team": updated}])
    (team, _), _ = _run(monkeypatch, llm, team=original, message="Give Tyranitar Rock Slide.")
    assert [p.name for p in team.team.pokemon] == [p.name for p in original.team.pokemon]
    assert "Rock Slide" in team.team.pokemon[0].moves


def test_refine_feedback_includes_prior_conversation(monkeypatch):
    updated = json_copy(VALID_TEAM)
    llm = FakeLLM([{"reply": "kept as is", "team": updated}])
    history = [
        {"role": "user", "content": "Swap Milotic for Gyarados."},
        {"role": "assistant", "content": "Done, Gyarados is in."},
    ]
    (_, _), _ = _run(monkeypatch, llm, messages=history, message="Now give it Waterfall.")
    assert "# CONVERSATION SO FAR" in llm.prompts[0]
    assert "Swap Milotic for Gyarados." in llm.prompts[0]
    assert "# USER'S LATEST REQUEST" in llm.prompts[0]
    assert "Now give it Waterfall." in llm.prompts[0]


def test_refine_illegal_team_is_repaired(monkeypatch):
    bad = json_copy(VALID_TEAM)
    bad["pokemon"][0]["moves"] = ["Will-O-Wisp", "Protect"]  # illegal for Tyranitar
    llm = FakeLLM([
        {"reply": "first try", "team": bad},
        {"reply": "fixed it", "team": json_copy(VALID_TEAM)},
    ])
    (team, reply), _ = _run(monkeypatch, llm)
    assert llm.calls == 2
    # the repair prompt carried the concrete legality problem
    assert "LEGALITY CORRECTIONS REQUIRED" in llm.prompts[1]
    assert "Will-O-Wisp" in llm.prompts[1]
    assert team.team.pokemon[0].moves == ["Rock Slide", "Crunch", "Protect"]
    assert "fixed it" in reply


def test_refine_never_returns_illegal_species(monkeypatch):
    # regression: even after all repair attempts, an illegal species must never
    # come back; the ORIGINAL legal team is kept instead
    bad = json_copy(VALID_TEAM)
    bad["pokemon"][0] = {"name": "Amoonguss", "item": "Focus Sash", "ability": "Regenerator",
                         "nature": "Bold", "evs": {"hp": 252, "def": 252},
                         "moves": ["Spore", "Rage Powder", "Protect"]}
    original = _proposed()
    llm = FakeLLM([{"reply": "replaced it", "team": bad}] * 5)
    (team, reply), _ = _run(monkeypatch, llm, team=original)
    assert team.title == original.title
    names = {p.name for p in team.team.pokemon}
    assert "Amoonguss" not in names
    assert "kept the previous version" in reply


def test_refine_keeps_previous_version_when_model_returns_no_team(monkeypatch):
    original = _proposed()
    llm = FakeLLM([{"reply": "I couldn't do that.", "team": None}])
    (team, reply), _ = _run(monkeypatch, llm, team=original)
    assert team.title == original.title
    assert [p.name for p in team.team.pokemon] == [p.name for p in original.team.pokemon]

def test_refine_uses_tools_when_client_supports(monkeypatch):
    # a tool-capable client drives refine through complete_with_tools and the
    # executor can actually run a deterministic tool
    seen = {}

    class ToolsLLM:
        supports_tools = True

        async def complete_with_tools(self, system, messages, *, tools, tool_executor, **kw):
            seen["tools"] = bool(tools)
            seen["exec_result"] = await tool_executor("calc_stats", {"set": {"name": "Tyranitar"}})
            return {"reply": "ok", "team": json_copy(VALID_TEAM)}

    (team, reply), _ = _run(monkeypatch, ToolsLLM())
    assert len(team.team.pokemon) == 6
    assert seen["tools"] is True
    assert seen["exec_result"]["stats"]["hp"] == 175  # Tyranitar base 100, no EVs
