from app.models.report import BuildResult, ProposedTeam
from app.models.threat import CounterMatrix, ThreatModel
from app.providers.pokepaste import parse_pokepaste
from app.render.markdown import render_markdown
from app.render.pokepaste import to_pokepaste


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