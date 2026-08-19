from app.engine.playstyle import match_style, uncovered_styles
from app.models.domain import Pokemon, Team


def _mon(name, moves=None, ability="", evs=None):
    return Pokemon(name=name, ability=ability, moves=moves or [], evs=evs or {})


def _team(*mons):
    t = Team()
    t.pokemon = list(mons)
    return t


def test_rain_team_matches():
    t = _team(
        _mon("Pelipper", moves=["Hurricane", "Tailwind"], ability="Drizzle"),
        _mon("Basculegion", moves=["Wave Crash"], ability="Swift Swim", evs={"hp": 4}),
    )
    assert match_style(t, "rain")


def test_rain_labelled_but_not_real():
    t = _team(
        _mon("Charizard", moves=["Heat Wave"], ability="Blaze"),
        _mon("Garchomp", moves=["Earthquake"], ability="Rough Skin"),
    )
    assert not match_style(t, "rain")


def test_sand_team_matches():
    t = _team(
        _mon("Tyranitar", moves=["Rock Slide"], ability="Sand Stream"),
        _mon("Excadrill", moves=["Earthquake"], ability="Sand Rush"),
    )
    assert match_style(t, "sand")


def test_trick_room_needs_slow_mons():
    fast_team = _team(_mon("Farigiraf", moves=["Trick Room"], ability="Armor Tail", evs={"spe": 252}))
    assert not match_style(fast_team, "trick room")
    slow_team = _team(
        _mon("Farigiraf", moves=["Trick Room"], ability="Armor Tail", evs={"hp": 252}),
        _mon("Kingambit", moves=["Kowtow Cleave"], evs={"hp": 252}),
        _mon("Milotic", moves=["Scald"], evs={"hp": 252}),
    )
    assert match_style(slow_team, "trick room")


def test_screens_team_matches():
    t = _team(_mon("Grimmsnarl", moves=["Reflect", "Light Screen"], ability="Prankster"))
    assert match_style(t, "screens")


def test_unknown_or_generic_styles_not_restrictive():
    t = _team(_mon("Gengar", moves=["Shadow Ball"], ability="Cursed Body"))
    assert match_style(t, "stall")
    assert match_style(t, "aggressive positioning")


def test_uncovered_styles_aggregates_and_aliases():
    sand_team = _team(_mon("Tyranitar", ability="Sand Stream"), _mon("Excadrill", ability="Sand Rush"))
    rain_team = _team(_mon("Pelipper", ability="Drizzle"), _mon("Basculegion", ability="Swift Swim"))
    assert uncovered_styles([sand_team], ["sand", "rain", "tr"]) == ["rain", "trick room"]
    assert uncovered_styles([sand_team, rain_team], ["sand", "rain"]) == []