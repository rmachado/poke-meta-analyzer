from app.engine.counters import build_counter_matrix
from app.engine.roster import build_roster_pool, _default_moves
from app.models.domain import Pokemon
from app.models.threat import MetaThreat, SetFrequency
from app.refs.store import get_store


def _kingambit_threat() -> MetaThreat:
    kg = Pokemon(
        id="983", name="Kingambit", types=["Dark", "Steel"],
        item="Black Glasses", ability="Defiant",
        moves=["Kowtow Cleave", "Sucker Punch", "Iron Head", "Protect"],
    )
    return MetaThreat(set_frequency=SetFrequency(pokemon=kg), teams_used_on=10)


def test_usage_weighted_ranking():
    """Meta-used counters rank above unranked niche OHKO options."""
    pool = build_roster_pool()
    usage = {"Charizard": 12.0, "Blaziken": 8.0}
    matrix = build_counter_matrix([_kingambit_threat()], pool, usage=usage)
    entry = matrix.entries[0]
    top = entry.counters[0]
    assert top.pokemon == "Charizard"
    assert top.ko_after == "OHKO"
    assert top.usage_percent == 12.0
    # any usage-0 counter must not outrank a used one in the same KO tier
    used = [c for c in entry.counters if c.usage_percent > 0]
    unused = [c for c in entry.counters if c.usage_percent == 0]
    assert used, "expected at least one meta-used counter"
    if unused:
        max_used = max(entry.counters.index(c) for c in used)
        min_unused = min(entry.counters.index(c) for c in unused)
        assert max_used < min_unused


def test_roster_uses_reliable_moves():
    """Recharge / negative-priority moves are excluded from default sets."""
    store = get_store()
    moves = set(_default_moves(store, "charizard", ["Fire", "Flying"]))
    assert "Blast Burn" not in moves
    assert "Hyper Beam" not in moves
    machamp = _default_moves(store, "machamp", ["Fighting"])
    assert "Focus Punch" not in machamp


def test_alolan_ninetales_not_a_fire_counter():
    """Roster Ninetales is Ice/Fairy; it must not counter Kingambit via Fire STAB."""
    store = get_store()
    ninetales = _default_moves(store, "ninetales", ["Ice", "Fairy"])
    # Overheat is a coverage move (non-STAB) for the Ice/Fairy form
    pool = build_roster_pool()
    matrix = build_counter_matrix([_kingambit_threat()], pool)
    names = [c.pokemon for c in matrix.entries[0].counters]
    assert "Ninetales" not in names


def test_default_moves_no_usage_ranking():
    """Without a usage map every counter is unranked (usage 0) but still valid."""
    pool = build_roster_pool()
    matrix = build_counter_matrix([_kingambit_threat()], pool)
    assert matrix.entries
    assert all(c.usage_percent == 0.0 for c in matrix.entries[0].counters)
