from app.models.report import BuildResult, ProposedTeam
from app.models.threat import CounterMatrix, ThreatModel
from app.providers.pokepaste import parse_pokepaste
from app.render.markdown import render_markdown
from app.render.pokepaste import to_champions_efforts, to_pokepaste


RAW = """Garchomp @ Life Orb
Ability: Rough Skin
Level: 50
- Earthquake
- Dragon Claw
- Rock Slide
- Protect
"""


def test_pokepaste_render_smoke():
    team = parse_pokepaste(RAW)
    text = to_pokepaste(team)
    assert "Garchomp @ Life Orb" in text
    assert "- Earthquake" in text
    assert "Tera Type: None" in text


def test_markdown_renders_result():
    team = parse_pokepaste(RAW)
    proposed = ProposedTeam(
        title="Test Team",
        archetype_label="Balance",
        team=team,
        how_to_pilot="Pilot it well.",
        suggested_leads=[["Garchomp", "Mawile"]],
        good_against=[{"archetype": "Opponent", "verdict": "favored", "reasoning": "calc"}],
        weaknesses=["fast ice"],
    )
    result = BuildResult(
        regulation_id="m-b",
        threat_model=ThreatModel(regulation_id="m-b"),
        counter_matrix=CounterMatrix(),
        teams=[proposed],
    )
    md = render_markdown(result)
    assert "# Anti-Meta Report" in md
    assert "Test Team" in md
    assert "favored" in md
    assert "Garchomp @ Life Orb" in md


def test_evs_scaled_to_champions_32_scale():
    # Pokémon Champions trains stats on a 0-32 base, not Showdown's 0-252.
    assert to_champions_efforts({"hp": 252, "atk": 252, "spe": 4}) == {"hp": 32, "atk": 32, "spe": 1}
    assert to_champions_efforts({"atk": 248}) == {"atk": 31}
    assert to_champions_efforts({}) == {}
    assert to_champions_efforts({"hp": 0, "atk": 2}) == {}

    team = parse_pokepaste(RAW)
    team.pokemon[0].evs = {"hp": 252, "atk": 252, "spe": 4}
    text = to_pokepaste(team)
    assert "EVs: 32 HP / 32 Atk / 1 Spe" in text
    assert "252" not in text