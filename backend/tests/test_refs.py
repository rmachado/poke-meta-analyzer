from app.refs.store import RefStore


def _store():
    return RefStore()


def test_type_chart_basics():
    s = _store()
    assert s.type_effectiveness("Fire", ["Grass"]) == 2.0
    assert s.type_effectiveness("Fire", ["Fire"]) == 0.5
    assert s.type_effectiveness("Normal", ["Ghost"]) == 0.0
    assert s.type_effectiveness("Water", ["Fire", "Rock"]) == 4.0
    assert s.type_effectiveness("Ground", ["Flying"]) == 0.0


def test_move_lookup():
    s = _store()
    m = s.move("Extreme Speed")
    assert m is not None
    assert m["basePower"] == 80
    assert m["type"] == "Normal"


def test_resolve_forms():
    s = _store()
    assert s.resolve_name("Arcanine-Hisui")["id"] == "059-h"
    assert s.resolve_name("Whimsicott")["id"] == "547"
    # mega name resolves to the base species id
    assert s.resolve_name("Mega Floette")["id"] == "670"


def test_base_stats():
    from app.models.domain import Pokemon

    s = _store()
    g = s.base_stats_for(Pokemon(name="Garchomp", id="445"))
    assert g.atk == 130
    assert s.types_for(Pokemon(name="Garchomp", id="445")) == ["Dragon", "Ground"]


def test_champion_mega_override():
    from app.models.domain import Pokemon

    s = _store()
    mf = s.base_stats_for(Pokemon(id="670", name="Mega Floette", is_mega=True, item="Floettite"))
    assert mf is not None and mf.spa == 155
    assert s.types_for(Pokemon(id="670", name="Mega Floette", is_mega=True, item="Floettite")) == ["Fairy"]