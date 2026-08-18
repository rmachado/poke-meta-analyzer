from app.engine.threatmodel import build_threat_model
from app.models.domain import Pokemon, Team
from app.providers.pokepaste import parse_pokepaste


RAW_A = """Whimsicott @ Focus Sash
Ability: Prankster
Level: 50
- Tailwind
- Moonblast
- Encore
- Protect

Kingambit @ Black Glasses
Ability: Defiant
Level: 50
- Kowtow Cleave
- Sucker Punch
- Iron Head
- Protect

Garchomp @ Life Orb
Ability: Rough Skin
Level: 50
- Earthquake
- Dragon Claw
- Protect

Floette @ Floettite
Ability: Flower Veil
Level: 50
- Moonblast
- Dazzling Gleam
- Light of Ruin
- Protect

Charizard @ Charizardite Y
Ability: Blaze
Level: 50
- Heat Wave
- Weather Ball
- Protect

Basculegion @ Choice Scarf
Ability: Adaptability
Level: 50
- Last Respects
- Wave Crash
- Aqua Jet
- Protect
"""

RAW_B = RAW_A.replace("Garchomp", "Dragonite")


def test_threat_model_aggregation():
    teams = [
        parse_pokepaste(RAW_A),
        parse_pokepaste(RAW_B),
    ]
    tm = build_threat_model(teams, "m-b", "", top_threats=5)
    names = [t.set_frequency.pokemon.display_name for t in tm.threats]
    assert "Kingambit" in names
    # archetype detected from 6-mon comp
    assert tm.archetypes
    assert tm.archetypes[0].usage_count >= 1


def test_counter_matrix_runs():
    from app.engine.counters import build_counter_matrix

    teams = [parse_pokepaste(RAW_A), parse_pokepaste(RAW_B)]
    tm = build_threat_model(teams, "m-b", "", top_threats=5)
    pool = [t.set_frequency.pokemon for t in tm.threats]
    matrix = build_counter_matrix(tm.threats, pool)
    assert len(matrix.entries) >= 1
    assert all(e.counters for e in matrix.entries)