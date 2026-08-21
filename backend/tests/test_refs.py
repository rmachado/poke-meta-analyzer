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


def test_gender_forms_resolve_correctly():
    # regression: ♂/♀ were stripped by normalization, so plain "Basculegion"
    # resolved to the FEMALE id and the male sprite was never shown.
    s = _store()
    assert s.resolve_name("Basculegion")["id"] == "902"
    assert s.resolve_name("Basculegion ♂")["id"] == "902"
    assert s.resolve_name("Basculegion ♀")["id"] == "902-f"
    assert s.resolve_name("Basculegion-M")["id"] == "902"
    assert s.resolve_name("Basculegion-F")["id"] == "902-f"
    assert s.resolve_name("Basculegion", gender="female")["id"] == "902-f"
    assert s.resolve_name("Meowstic")["id"] == "678"
    assert s.resolve_name("Meowstic ♀")["id"] == "678-f"


def test_gender_form_stats():
    from app.models.domain import Pokemon

    s = _store()
    male = s.base_stats_for(Pokemon(name="Basculegion"))
    female = s.base_stats_for(Pokemon(name="Basculegion ♀"))
    assert male is not None and female is not None
    assert male.atk == 112 and male.spa == 80
    assert female.atk == 92 and female.spa == 100


def test_selectable_forms_include_rotom_and_regional():
    s = _store()
    forms = s.selectable_forms(["Rotom", "Ninetales", "Basculegion"])
    names = {f["name"] for lst in forms.values() for f in lst}
    assert "Rotom-Wash" in names
    assert "Rotom-Heat" in names
    assert "Ninetales-Alola" in names
    assert "Basculegion ♀" in names
    assert "Basculegion ♂" in names


def test_form_learnset_merges_base_and_form_moves():
    from app.models.domain import Pokemon

    s = _store()
    rotom = s.learnset_moves(Pokemon(name="Rotom-Wash"))
    assert rotom is not None
    assert "thunderbolt" in rotom and "hydropump" in rotom  # base + form move
    alolan = s.learnset_moves(Pokemon(name="Ninetales-Alola"))
    assert alolan is not None
    assert "blizzard" in alolan and "auroraveil" in alolan


def test_mega_resolves_own_ability_without_stone():
    # regression: 'Mega Swampert' without a stone could not resolve its own
    # ability ('Swift Swim'), so a correct mega was rejected as illegal.
    from app.engine.legality import LegalValidator
    from app.models.domain import Pokemon

    s = _store()
    assert s.pokemon_key("Mega Swampert") == "swampertmega"
    assert s.abilities_for(Pokemon(name="Mega Swampert", is_mega=True)) == ["Swift Swim"]
    v = LegalValidator("m-b")
    mega = Pokemon(name="Mega Swampert", ability="Swift Swim", moves=["Protect"], is_mega=True)
    assert v.ability_legal(mega)          # the Mega's own ability
    base = Pokemon(name="Mega Swampert", ability="Torrent", moves=["Protect"], is_mega=True)
    assert v.ability_legal(base)          # the base form's ability is legal too