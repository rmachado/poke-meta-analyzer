import asyncio

import pytest

from app.builders.llm_builder import LLMTeamBuilder
from app.config import get_settings
from app.engine.legality import LegalValidator
from app.llm.base import LLMError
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
        {"name": "Mega Floette", "item": "Floettite", "ability": "Fairy Aura",
         "nature": "Modest", "evs": {"hp": 252, "spa": 252},
         "moves": ["Moonblast", "Light of Ruin", "Dazzling Gleam", "Protect"]},
        {"name": "Kingambit", "item": "Black Glasses", "ability": "Defiant",
         "nature": "Adamant", "evs": {"hp": 252, "atk": 252},
         "moves": ["Kowtow Cleave", "Iron Head", "Low Kick", "Protect"]},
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
        return {"teams": [_distinct_team(self.titlen)]}


def json_copy(obj):
    return __import__("json").loads(__import__("json").dumps(obj))


def _team_doc(title, archetype, *mons):
    return {
        "title": title,
        "archetype_label": archetype,
        "pokemon": list(mons),
        "how_to_pilot": "Pilot.",
        "suggested_leads": [[mons[0]["name"], mons[1]["name"]]],
        "key_interactions": [],
        "good_against": [],
        "weaknesses": [],
    }


# Distinct, pre-validated legal compositions so composition-based dedup does
# not collapse multiple generated teams into one in the tests. Every pair
# shares at most 4 of 6 species (so none are composition-duplicates).
_DISTINCT_TEAMS = [
    _team_doc("Sand Core", "Sand Balance",
        {"name": "Tyranitar", "item": "Assault Vest", "ability": "Sand Stream", "nature": "Adamant", "evs": {"hp": 252, "atk": 252}, "moves": ["Rock Slide", "Crunch", "Protect"]},
        {"name": "Excadrill", "item": "Life Orb", "ability": "Sand Rush", "nature": "Jolly", "evs": {"atk": 252, "spe": 252, "hp": 4}, "moves": ["Earthquake", "Iron Head", "Rock Slide", "Protect"]},
        {"name": "Mega Floette", "item": "Floettite", "ability": "Fairy Aura", "nature": "Modest", "evs": {"hp": 252, "spa": 252}, "moves": ["Moonblast", "Light of Ruin", "Dazzling Gleam", "Protect"]},
        {"name": "Kingambit", "item": "Black Glasses", "ability": "Defiant", "nature": "Adamant", "evs": {"hp": 252, "atk": 252}, "moves": ["Kowtow Cleave", "Iron Head", "Low Kick", "Protect"]},
        {"name": "Whimsicott", "item": "Focus Sash", "ability": "Prankster", "nature": "Timid", "evs": {"hp": 4, "spe": 252, "spa": 252}, "moves": ["Tailwind", "Moonblast", "Encore", "Protect"]},
        {"name": "Milotic", "item": "Sitrus Berry", "ability": "Competitive", "nature": "Bold", "evs": {"hp": 252, "def": 252}, "moves": ["Scald", "Ice Beam", "Recover", "Protect"]}),
    _team_doc("Water Dragon", "Bulky Offense",
        {"name": "Garchomp", "item": "Life Orb", "ability": "Rough Skin", "nature": "Jolly", "evs": {"atk": 252, "spe": 252, "hp": 4}, "moves": ["Earthquake", "Rock Slide", "Protect"]},
        {"name": "Gyarados", "item": "Life Orb", "ability": "Intimidate", "nature": "Jolly", "evs": {"atk": 252, "spe": 252, "hp": 4}, "moves": ["Waterfall", "Crunch", "Protect"]},
        {"name": "Conkeldurr", "item": "Assault Vest", "ability": "Iron Fist", "nature": "Adamant", "evs": {"hp": 252, "atk": 252}, "moves": ["Mach Punch", "Drain Punch", "Protect"]},
        {"name": "Blastoise", "item": "Sitrus Berry", "ability": "Torrent", "nature": "Modest", "evs": {"hp": 252, "spa": 252}, "moves": ["Hydro Pump", "Ice Beam", "Protect"]},
        {"name": "Milotic", "item": "Leftovers", "ability": "Competitive", "nature": "Bold", "evs": {"hp": 252, "def": 252}, "moves": ["Scald", "Ice Beam", "Recover", "Protect"]},
        {"name": "Mega Floette", "item": "Floettite", "ability": "Fairy Aura", "nature": "Modest", "evs": {"hp": 252, "spa": 252}, "moves": ["Moonblast", "Light of Ruin", "Dazzling Gleam", "Protect"]}),
    _team_doc("Ground Fire Bulky", "Bulky Balance",
        {"name": "Tyranitar", "item": "Assault Vest", "ability": "Sand Stream", "nature": "Adamant", "evs": {"hp": 252, "atk": 252}, "moves": ["Rock Slide", "Crunch", "Protect"]},
        {"name": "Garchomp", "item": "Life Orb", "ability": "Rough Skin", "nature": "Jolly", "evs": {"atk": 252, "spe": 252, "hp": 4}, "moves": ["Earthquake", "Rock Slide", "Protect"]},
        {"name": "Conkeldurr", "item": "Assault Vest", "ability": "Iron Fist", "nature": "Adamant", "evs": {"hp": 252, "atk": 252}, "moves": ["Mach Punch", "Drain Punch", "Protect"]},
        {"name": "Blastoise", "item": "Sitrus Berry", "ability": "Torrent", "nature": "Modest", "evs": {"hp": 252, "spa": 252}, "moves": ["Hydro Pump", "Ice Beam", "Protect"]},
        {"name": "Whimsicott", "item": "Focus Sash", "ability": "Prankster", "nature": "Timid", "evs": {"hp": 4, "spe": 252, "spa": 252}, "moves": ["Tailwind", "Moonblast", "Encore", "Protect"]},
        {"name": "Gyarados", "item": "Life Orb", "ability": "Intimidate", "nature": "Jolly", "evs": {"atk": 252, "spe": 252, "hp": 4}, "moves": ["Waterfall", "Crunch", "Protect"]}),
    _team_doc("Sand Water Core", "Sand Balance",
        {"name": "Tyranitar", "item": "Assault Vest", "ability": "Sand Stream", "nature": "Adamant", "evs": {"hp": 252, "atk": 252}, "moves": ["Rock Slide", "Crunch", "Protect"]},
        {"name": "Excadrill", "item": "Life Orb", "ability": "Sand Rush", "nature": "Jolly", "evs": {"atk": 252, "spe": 252, "hp": 4}, "moves": ["Earthquake", "Iron Head", "Rock Slide", "Protect"]},
        {"name": "Kingambit", "item": "Black Glasses", "ability": "Defiant", "nature": "Adamant", "evs": {"hp": 252, "atk": 252}, "moves": ["Kowtow Cleave", "Iron Head", "Low Kick", "Protect"]},
        {"name": "Blastoise", "item": "Sitrus Berry", "ability": "Torrent", "nature": "Modest", "evs": {"hp": 252, "spa": 252}, "moves": ["Hydro Pump", "Ice Beam", "Protect"]},
        {"name": "Garchomp", "item": "Life Orb", "ability": "Rough Skin", "nature": "Jolly", "evs": {"atk": 252, "spe": 252, "hp": 4}, "moves": ["Earthquake", "Rock Slide", "Protect"]},
        {"name": "Milotic", "item": "Sitrus Berry", "ability": "Competitive", "nature": "Bold", "evs": {"hp": 252, "def": 252}, "moves": ["Scald", "Ice Beam", "Recover", "Protect"]}),
    _team_doc("Speed Control Bulky", "Bulky Balance",
        {"name": "Whimsicott", "item": "Focus Sash", "ability": "Prankster", "nature": "Timid", "evs": {"hp": 4, "spe": 252, "spa": 252}, "moves": ["Tailwind", "Moonblast", "Encore", "Protect"]},
        {"name": "Milotic", "item": "Sitrus Berry", "ability": "Competitive", "nature": "Bold", "evs": {"hp": 252, "def": 252}, "moves": ["Scald", "Ice Beam", "Recover", "Protect"]},
        {"name": "Gyarados", "item": "Life Orb", "ability": "Intimidate", "nature": "Jolly", "evs": {"atk": 252, "spe": 252, "hp": 4}, "moves": ["Waterfall", "Crunch", "Protect"]},
        {"name": "Conkeldurr", "item": "Assault Vest", "ability": "Iron Fist", "nature": "Adamant", "evs": {"hp": 252, "atk": 252}, "moves": ["Mach Punch", "Drain Punch", "Protect"]},
        {"name": "Kingambit", "item": "Black Glasses", "ability": "Defiant", "nature": "Adamant", "evs": {"hp": 252, "atk": 252}, "moves": ["Kowtow Cleave", "Iron Head", "Low Kick", "Protect"]},
        {"name": "Excadrill", "item": "Life Orb", "ability": "Sand Rush", "nature": "Jolly", "evs": {"atk": 252, "spe": 252, "hp": 4}, "moves": ["Earthquake", "Iron Head", "Rock Slide", "Protect"]}),
]


def _distinct_team(i):
    """Return the i-th distinct legal composition (unique title)."""
    team = json_copy(_DISTINCT_TEAMS[i % len(_DISTINCT_TEAMS)])
    team["title"] = f"{team['title']} {i}"
    return team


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


def test_one_sequential_call_per_team(monkeypatch):
    # teams are built one at a time (sequential diversity); each distinct team
    # is a single LLM call with no repair needed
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


def test_sequential_generation_feeds_avoid_species(monkeypatch):
    # after the first team is accepted, the second generation's prompt must
    # carry an explicit list of species already used, so distinctness is
    # enforced by construction rather than left to chance
    class RecorderLLM:
        def __init__(self):
            self.calls = 0
            self.prompts = []
        async def complete(self, system, messages, **kw):
            self.calls += 1
            self.prompts.append(messages[-1]["content"])
            return {"teams": [_distinct_team(self.calls)]}

    builder = LLMTeamBuilder()
    fake = RecorderLLM()
    monkeypatch.setattr("app.builders.llm_builder.get_llm_client", lambda: fake)
    tm = ThreatModel(regulation_id="m-b", date_range="", threats=[], archetypes=[])
    cm = CounterMatrix(entries=[])
    teams = asyncio.run(builder.build(tm, cm, _req(2), progress=lambda m: None))
    assert len(teams) == 2
    assert len(fake.prompts) == 2
    first_species = {p.name.lower() for p in teams[0].team.pokemon}
    # the second prompt names at least one species used by the first team
    assert "# DISTINCTNESS REQUIRED" in fake.prompts[1]
    assert any(s in fake.prompts[1] for s in first_species)


def test_illegal_team_is_fed_back_and_corrected(monkeypatch):
    # first response has an illegal move; the repair loop must feed the problem
    # back to the LLM and only accept once the corrected team is returned
    bad = json_copy(VALID_TEAM)
    bad["pokemon"][0]["moves"] = ["Will-O-Wisp", "Protect"]  # illegal for Tyranitar
    responses = [
        {"teams": [bad]},
        {"teams": [json_copy(VALID_TEAM)]},
    ]

    class SeqLLM:
        def __init__(self):
            self.calls = 0
            self.prompt = None

        async def complete(self, system, messages, **kw):
            self.calls += 1
            self.prompt = messages[-1]["content"]
            return responses[min(self.calls, len(responses)) - 1]

    builder = LLMTeamBuilder()
    fake = SeqLLM()
    monkeypatch.setattr("app.builders.llm_builder.get_llm_client", lambda: fake)
    tm = ThreatModel(regulation_id="m-b", date_range="", threats=[], archetypes=[])
    cm = CounterMatrix(entries=[])
    teams = asyncio.run(builder.build(tm, cm, _req(1), progress=lambda m: None))
    assert len(teams) == 1
    assert fake.calls == 2  # initial attempt + one repair attempt
    # the repair prompt carried the concrete legality problem
    assert "not a legal move" in fake.prompt
    assert "Will-O-Wisp" in fake.prompt


def test_illegal_species_never_returned_even_after_repairs(monkeypatch):
    # regression: an illegal species (Amoonguss/Cresselia are not in M-B's
    # roster) must NOT end up in a returned team, even when the LLM keeps
    # returning it across all repair attempts — it should be dropped instead
    bad = json_copy(VALID_TEAM)
    bad["pokemon"][0] = {"name": "Amoonguss", "item": "Focus Sash", "ability": "Regenerator",
                         "nature": "Bold", "evs": {"hp": 252, "def": 252},
                         "moves": ["Spore", "Rage Powder", "Protect"]}
    too = json_copy(VALID_TEAM)
    too["pokemon"][1] = {"name": "Cresselia", "item": "Sitrus Berry", "ability": "Levitate",
                         "nature": "Sassy", "evs": {"hp": 252, "def": 252},
                         "moves": ["Ice Beam", "Trick Room", "Protect"]}

    class StubbornLLM:
        # always returns an illegal-team response regardless of feedback
        async def complete(self, system, messages, **kw):
            # alternate so both illegal species are exercised
            if "Amoonguss" in messages[-1]["content"] and "LEGALITY" in messages[-1]["content"]:
                return {"teams": [too]}
            return {"teams": [bad]}

    builder = LLMTeamBuilder()
    fake = StubbornLLM()
    monkeypatch.setattr("app.builders.llm_builder.get_llm_client", lambda: fake)
    tm = ThreatModel(regulation_id="m-b", date_range="", threats=[], archetypes=[])
    cm = CounterMatrix(entries=[])
    teams = asyncio.run(builder.build(tm, cm, _req(1), progress=lambda m: None))
    # nothing should be returned — no illegal species may slip through
    assert len(teams) == 0
    returned_names = {p["name"] for t in teams for p in t["team"]["pokemon"]}
    assert "Amoonguss" not in returned_names and "Cresselia" not in returned_names


def test_move_feedback_includes_legal_moves(monkeypatch):
    # when a move is rejected, the repair feedback must show the species' legal
    # moves (regulation-agnostic, derived from current data) so the model has
    # concrete options instead of guessing from memory
    bad = json_copy(VALID_TEAM)
    bad["pokemon"][0] = {"name": "Conkeldurr", "item": "Assault Vest", "ability": "Iron Fist",
                         "nature": "Adamant", "evs": {"hp": 252, "atk": 252},
                         "moves": ["Mach Punch", "Fissure", "Protect"]}  # Fissure illegal

    class Recording:
        def __init__(self):
            self.prompts = []
            self.calls = 0

        async def complete(self, system, messages, **kw):
            self.calls += 1
            self.prompts.append(messages[-1]["content"])
            if self.calls == 1:
                return {"teams": [bad]}  # illegal: Fissure on Conkeldurr
            return {"teams": [json_copy(VALID_TEAM)]}  # corrected

    builder = LLMTeamBuilder()
    fake = Recording()
    monkeypatch.setattr("app.builders.llm_builder.get_llm_client", lambda: fake)
    tm = ThreatModel(regulation_id="m-b", date_range="", threats=[], archetypes=[])
    cm = CounterMatrix(entries=[])
    teams = asyncio.run(builder.build(tm, cm, _req(1), progress=lambda m: None))
    assert len(teams) == 1
    # the repair prompt told the model Conkeldurr's legal moves
    assert any("Fissure" in p for p in fake.prompts)
    assert any("Legal moves for" in p and "Conkeldurr" in p for p in fake.prompts)

def test_refills_abandoned_slots_across_attempts(monkeypatch):
    # request 2 teams; the model first returns illegal teams. The sequential
    # builder must REFILL abandoned slots on later attempts so it still
    # delivers the requested count instead of returning fewer.
    bad = json_copy(VALID_TEAM)
    bad["pokemon"][0] = {"name": "Amoonguss", "item": "Focus Sash", "ability": "Regenerator",
                         "nature": "Bold", "evs": {"hp": 252, "def": 252},
                         "moves": ["Spore", "Rage Powder", "Protect"]}

    class Refilling:
        def __init__(self):
            self.calls = 0
            self.n = 0

        async def complete(self, system, messages, **kw):
            self.calls += 1
            # first few calls: illegal -> dropped
            if self.calls <= 2:
                return {"teams": [bad]}
            # later calls: legal teams
            self.n += 1
            return {"teams": [_distinct_team(self.n)]}

    builder = LLMTeamBuilder()
    fake = Refilling()
    monkeypatch.setattr("app.builders.llm_builder.get_llm_client", lambda: fake)
    tm = ThreatModel(regulation_id="m-b", date_range="", threats=[], archetypes=[])
    cm = CounterMatrix(entries=[])
    teams = asyncio.run(builder.build(tm, cm, _req(2), progress=lambda m: None))
    assert len(teams) == 2  # requested 2, got 2 via refill
    assert fake.calls >= 4  # 2 (failed) + at least 2 (refill)


def test_failing_llm_call_does_not_abort_build(monkeypatch):
    # regression: a single task raising (e.g. LLMError on HTTP/JSON failure)
    # used to propagate out of asyncio.as_completed and abort the entire batch.
    # Each failing slot must be isolated and refilled.
    class FlakyLLM:
        def __init__(self):
            self.calls = 0
            self.titlen = 0
            self.first = True

        async def complete(self, system, messages, **kw):
            self.calls += 1
            if self.first:
                self.first = False
                raise RuntimeError("LLM exploded")
            self.titlen += 1
            return {"teams": [_distinct_team(self.titlen)]}

    builder = LLMTeamBuilder()
    fake = FlakyLLM()
    monkeypatch.setattr("app.builders.llm_builder.get_llm_client", lambda: fake)
    tm = ThreatModel(regulation_id="m-b", date_range="", threats=[], archetypes=[])
    cm = CounterMatrix(entries=[])
    teams = asyncio.run(builder.build(tm, cm, _req(2), progress=lambda m: None))
    assert len(teams) == 2  # failed slot refilled, not a crash


def test_empty_response_does_not_crash(monkeypatch):
    # regression: an empty/malformed first response made _build_one reference
    # an unbound `proposed` (UnboundLocalError) and crash the whole build.
    class EmptyLLM:
        async def complete(self, system, messages, **kw):
            return {"teams": []}

    builder = LLMTeamBuilder()
    monkeypatch.setattr("app.builders.llm_builder.get_llm_client", lambda: EmptyLLM())
    tm = ThreatModel(regulation_id="m-b", date_range="", threats=[], archetypes=[])
    cm = CounterMatrix(entries=[])
    teams = asyncio.run(builder.build(tm, cm, _req(2), progress=lambda m: None))
    assert teams == []


def test_non_object_response_does_not_crash(monkeypatch):
    # top-level-list JSON from the model (not a dict) must be handled gracefully
    class ListLLM:
        async def complete(self, system, messages, **kw):
            return [{"teams": []}]

    builder = LLMTeamBuilder()
    monkeypatch.setattr("app.builders.llm_builder.get_llm_client", lambda: ListLLM())
    tm = ThreatModel(regulation_id="m-b", date_range="", threats=[], archetypes=[])
    cm = CounterMatrix(entries=[])
    teams = asyncio.run(builder.build(tm, cm, _req(1), progress=lambda m: None))
    assert teams == []


def test_move_feedback_scoped_to_flagged_species():
    # regression: any illegal move made the builder append "Legal moves for X"
    # for ALL six Pokémon. Only the species with the rejected move should get
    # its legal-move list.
    from app.builders.llm_builder import LLMTeamBuilder
    from app.engine.legality import LegalValidator
    from app.refs.store import get_store

    bad = json_copy(VALID_TEAM)
    bad["pokemon"][0] = {"name": "Conkeldurr", "item": "Assault Vest", "ability": "Iron Fist",
                         "nature": "Adamant", "evs": {"hp": 252, "atk": 252},
                         "moves": ["Mach Punch", "Fissure", "Protect"]}  # Fissure illegal
    builder = LLMTeamBuilder()
    validator = LegalValidator("m-b")
    proposed = builder._parse_team(bad, get_store())
    issues = validator.legality_report(proposed.team)
    reasons = builder._enrich_feedback(issues, proposed.team, validator)
    legal_hints = [r for r in reasons if r.startswith("Legal moves for")]
    assert len(legal_hints) == 1
    assert "Conkeldurr" in legal_hints[0]


def test_near_duplicate_composition_is_rejected(monkeypatch):
    # regression: parallel generation with the same prompt can produce two
    # teams with the same species and near-identical sets but different titles.
    # They must be treated as duplicates (composition-based, not title-based)
    # and only one accepted.
    from app.builders.llm_builder import LLMTeamBuilder
    from app.engine.legality import LegalValidator
    from app.refs.store import get_store

    v = json_copy(VALID_TEAM)
    v2 = json_copy(VALID_TEAM)
    v2["title"] = "Sand Core 2"  # different title, same composition

    class DupeLLM:
        def __init__(self):
            self.n = 0
        async def complete(self, system, messages, **kw):
            self.n += 1
            return {"teams": [json_copy(v if self.n % 2 else v2)]}

    builder = LLMTeamBuilder()
    fake = DupeLLM()
    monkeypatch.setattr("app.builders.llm_builder.get_llm_client", lambda: fake)
    tm = ThreatModel(regulation_id="m-b", date_range="", threats=[], archetypes=[])
    cm = CounterMatrix(entries=[])
    teams = asyncio.run(builder.build(tm, cm, _req(2), progress=lambda m: None))
    # only one distinct composition accepted even though 2 teams requested
    assert len(teams) == 1


def test_same_species_different_set_is_not_a_duplicate():
    # the same 6 species with meaningfully different sets is a DIFFERENT
    # composition and must not be deduped away
    from app.builders.llm_builder import LLMTeamBuilder
    from app.refs.store import get_store

    a = json_copy(VALID_TEAM)
    b = json_copy(VALID_TEAM)
    b["title"] = "Sand Core (bulky variant)"
    b["pokemon"][0]["item"] = "Leftovers"
    b["pokemon"][1]["ability"] = "Sand Force"
    b["pokemon"][2]["moves"] = ["Moonblast", "Hyper Voice", "Dazzling Gleam", "Protect"]
    b["pokemon"][3]["item"] = "Sitrus Berry"
    builder = LLMTeamBuilder()
    store = get_store()
    sig_a = builder._team_signature(builder._parse_team(a, store).team)
    sig_b = builder._team_signature(builder._parse_team(b, store).team)
    assert not builder._teams_are_duplicates(sig_a, sig_b)


def test_feedback_includes_legal_abilities_and_items():
    # regression: when an ability or item is rejected, the feedback must give
    # the model concrete legal options (abilities + item guidance), not just
    # moves — so it can self-correct without guessing from memory.
    from app.builders.llm_builder import LLMTeamBuilder
    from app.engine.legality import LegalValidator
    from app.refs.store import get_store

    bad = json_copy(VALID_TEAM)
    bad["pokemon"][0] = {"name": "Conkeldurr", "item": "Assault Vest", "ability": "Wonder Guard",
                         "nature": "Adamant", "evs": {"hp": 252, "atk": 252},
                         "moves": ["Mach Punch", "Drain Punch", "Protect"]}  # Wonder Guard illegal
    bad["pokemon"][1] = {"name": "Tyranitar", "item": "Focus Sash", "ability": "Sand Stream",
                         "nature": "Adamant", "evs": {"hp": 252, "atk": 252},
                         "moves": ["Rock Slide", "Crunch", "Protect"]}
    # give Tyranitar an illegal item (a mega stone that isn't its own) to
    # exercise the item-feedback path on a recognized species
    bad["pokemon"][1]["item"] = "Whimsicott"
    builder = LLMTeamBuilder()
    validator = LegalValidator("m-b")
    proposed = builder._parse_team(bad, get_store())
    issues = validator.legality_report(proposed.team)
    reasons = builder._enrich_feedback(issues, proposed.team, validator)
    joined = "\n".join(reasons)
    assert any(r.startswith("Legal abilities for") and "Conkeldurr" in r for r in reasons)
    assert "Iron Fist" in joined  # one of Conkeldurr's real abilities
    assert any(r.startswith("Legal held items for") and "Tyranitar" in r for r in reasons)
    assert "Tyranitarite" in joined  # Tyranitar's own mega stone offered


def test_builder_uses_tools_path_when_client_supports(monkeypatch):
    # a client that supports function calling must be driven through
    # complete_with_tools with the tool schemas, and the executor must be able
    # to actually run a deterministic tool
    seen = {}

    class ToolingLLM:
        supports_tools = True

        def __init__(self):
            self.calls = 0

        async def complete_with_tools(self, system, messages, *, tools, tool_executor, **kw):
            self.calls += 1
            seen["tools"] = tools
            # run a real tool through the executor to prove it's wired
            seen["exec_result"] = await tool_executor("species_info", {"name": "Tyranitar"})
            return {"teams": [json_copy(VALID_TEAM)]}

    builder = LLMTeamBuilder()
    fake = ToolingLLM()
    monkeypatch.setattr("app.builders.llm_builder.get_llm_client", lambda: fake)
    tm = ThreatModel(regulation_id="m-b", date_range="", threats=[], archetypes=[])
    cm = CounterMatrix(entries=[])
    teams = asyncio.run(builder.build(tm, cm, _req(1), progress=lambda m: None))
    assert len(teams) == 1
    assert fake.calls == 1
    assert seen["tools"]  # non-empty OpenAI schema list passed to the client
    assert seen["exec_result"]["base_name"] == "Tyranitar"


def test_builder_tool_repair_feedback_is_bare(monkeypatch):
    # with tools active, legality repair feedback is the BARE issue list — the
    # model fetches legal options itself via list_legal_moves, so we no longer
    # inline the species' full legal-move list into the repair prompt
    bad = json_copy(VALID_TEAM)
    bad["pokemon"][0]["moves"] = ["Will-O-Wisp", "Protect"]  # illegal for Tyranitar
    prompts = []

    class ToolsLLM:
        supports_tools = True

        def __init__(self):
            self.calls = 0

        async def complete_with_tools(self, system, messages, *, tools, tool_executor, **kw):
            self.calls += 1
            prompts.append(messages[-1]["content"])
            if self.calls == 1:
                return {"teams": [bad]}
            return {"teams": [json_copy(VALID_TEAM)]}

    builder = LLMTeamBuilder()
    fake = ToolsLLM()
    monkeypatch.setattr("app.builders.llm_builder.get_llm_client", lambda: fake)
    tm = ThreatModel(regulation_id="m-b", date_range="", threats=[], archetypes=[])
    cm = CounterMatrix(entries=[])
    teams = asyncio.run(builder.build(tm, cm, _req(1), progress=lambda m: None))
    assert len(teams) == 1
    assert fake.calls == 2
    assert "not a legal move" in prompts[1]
    assert "Legal moves for" not in prompts[1]


def test_builder_uses_tool_context_threat_model(monkeypatch):
    # matchup_profile must resolve the threat model seeded through the ToolContext
    # so the model can ask "how does my candidate do vs the meta threats"
    from app.models.domain import Pokemon, SetFrequency
    from app.models.threat import MetaThreat

    threat = MetaThreat(
        set_frequency=SetFrequency(
            pokemon=Pokemon(name="Garchomp", moves=["Earthquake", "Rock Slide", "Protect"],
                            item="Life Orb", ability="Rough Skin", nature="Jolly",
                            evs={"atk": 252, "spe": 252, "hp": 4}),
            usage_percent=12.0,
        ),
        teams_used_on=5,
    )
    tm = ThreatModel(regulation_id="m-b", threats=[threat])
    seen = {}

    class ToolingLLM:
        supports_tools = True

        async def complete_with_tools(self, system, messages, *, tools, tool_executor, **kw):
            seen["profile"] = await tool_executor(
                "matchup_profile",
                {"candidate": {"name": "Mega Floette", "item": "Floettite",
                               "ability": "Fairy Aura", "nature": "Modest",
                               "evs": {"hp": 252, "spa": 252},
                               "moves": ["Moonblast", "Protect"]}},
            )
            return {"teams": [json_copy(VALID_TEAM)]}

    builder = LLMTeamBuilder()
    fake = ToolingLLM()
    monkeypatch.setattr("app.builders.llm_builder.get_llm_client", lambda: fake)
    cm = CounterMatrix(entries=[])
    teams = asyncio.run(builder.build(tm, cm, _req(1), progress=lambda m: None))
    assert len(teams) == 1
    assert seen["profile"]["results"][0]["threat"] == "Garchomp"
    assert seen["profile"]["results"][0]["ko"] == "OHKO"


def test_builder_falls_back_when_tools_fail(monkeypatch):
    # if complete_with_tools raises (e.g. the endpoint 500s on a large tool
    # round), the builder must fall back to the prompt-only path and still
    # produce a team instead of dropping the slot
    class FlakyToolsLLM:
        supports_tools = True

        def __init__(self):
            self.tool_calls = 0
            self.complete_calls = 0
            self.roster_prompt = None

        async def complete_with_tools(self, system, messages, **kw):
            self.tool_calls += 1
            raise LLMError("LLM HTTP 500: Internal server error")

        async def complete(self, system, messages, **kw):
            self.complete_calls += 1
            self.roster_prompt = system
            return {"teams": [json_copy(VALID_TEAM)]}

    builder = LLMTeamBuilder()
    fake = FlakyToolsLLM()
    monkeypatch.setattr("app.builders.llm_builder.get_llm_client", lambda: fake)
    tm = ThreatModel(regulation_id="m-b", date_range="", threats=[], archetypes=[])
    cm = CounterMatrix(entries=[])
    teams = asyncio.run(builder.build(tm, cm, _req(1), progress=lambda m: None))
    assert len(teams) == 1
    assert fake.tool_calls == 1
    assert fake.complete_calls == 1
    # the fallback prompt inlines the full roster (the model has no tools to
    # fetch legality with), so it must NOT be the names-only index
    assert "LEGAL base Pokémon" in fake.roster_prompt
    assert "LEGAL ROSTER INDEX" not in fake.roster_prompt
