from app.providers.pokepaste import parse_pokepaste


RAW = """Arcanine-Hisui @ Focus Sash
Ability: Rock Head
Level: 50
Tera Type: None
EVs: 252 Atk / 4 SpD / 252 Spe
Jolly Nature
- Flare Blitz
- Head Smash
- Extreme Speed
- Protect

Mega Floette @ Floettite
Ability: Flower Veil
Level: 50
Tera Type: None
- Moonblast
- Dazzling Gleam
- Light of Ruin
- Protect
"""


def test_parse_two_pokemon():
    team = parse_pokepaste(RAW)
    assert len(team.pokemon) == 2


def test_parse_moves_and_item():
    team = parse_pokepaste(RAW)
    p0 = team.pokemon[0]
    assert p0.name == "Arcanine-Hisui"
    assert p0.item == "Focus Sash"
    assert p0.ability == "Rock Head"
    assert p0.evs == {"atk": 252, "spd": 4, "spe": 252}
    assert p0.nature == "Jolly"
    assert "Extreme Speed" in p0.moves


def test_parse_mega_detection():
    team = parse_pokepaste(RAW)
    assert team.pokemon[1].is_mega is True
    assert team.pokemon[1].item == "Floettite"


def test_resolve_name():
    from app.refs.store import get_store

    team = parse_pokepaste(RAW, resolve_name=get_store().resolve_name)
    assert team.pokemon[0].id == "059-h"


def test_parse_html_pre_blocks():
    html = """
    <pre><span class="type-fire">Charizard</span> @ Charizardite Y
<span class="attr">Ability: </span>Blaze
<span class="type-normal">-</span> Heat Wave
<span class="type-normal">-</span> Protect
</pre>
<pre><span class="type-grass">Venusaur</span> @ Focus Sash
<span class="attr">Ability: </span>Chlorophyll
<span class="type-normal">-</span> Sleep Powder
</pre>
"""
    team = parse_pokepaste(html)
    assert len(team.pokemon) == 2
    assert team.pokemon[0].moves == ["Heat Wave", "Protect"]