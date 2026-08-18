from app.engine.damage import calc_damage
from app.engine.speed import base_speed, effective_speed
from app.models.domain import Pokemon
from app.refs.store import RefStore


def _s():
    return RefStore()


def _mk(name, id_, item="", ability="", nature="Adamant", evs=None, moves=None, mega=False):
    return Pokemon(
        id=id_, name=name, item=item, ability=ability, nature=nature,
        evs=evs or {}, moves=moves or ["Protect"], is_mega=mega,
    )


def test_damage_known_case():
    s = _s()
    # Kingambit Kowtow Cleave vs a low-def mon should be a big chunk
    king = _mk("Kingambit", "983", "Black Glasses", "Defiant", "Adamant",
               {"atk": 252}, ["Kowtow Cleave", "Sucker Punch"])
    whip = _mk("Whimsicott", "547", "Focus Sash", "Prankster", "Timid",
               {"hp": 4, "spe": 252})
    res = calc_damage(king, whip, "Kowtow Cleave", s)
    assert res is not None
    assert 0 < res.best.min < res.best.max


def test_damage_super_effective():
    s = _s()
    # Floette (mega) Moonblast vs Garchomp is super effective (4x? 2x fairy vs
    # dragon -> 2x; dragon/ground: fairy x2)
    floette = _mk("Mega Floette", "670", "Floettite", "Fairy Aura", "Modest",
                  {"spa": 252}, ["Moonblast"], mega=True)
    chomp = _mk("Garchomp", "445", "Life Orb", "Rough Skin", "Jolly", {"hp": 4, "spe": 252})
    res = calc_damage(floette, chomp, "Moonblast", s)
    assert res is not None and res.effectiveness == 2.0
    assert res.ko_text in ("OHKO", "2HKO", "")


def test_speed():
    s = _s()
    whip = _mk("Whimsicott", "547", moves=["Tailwind"], nature="Timid", evs={"spe": 252})
    speed = base_speed(whip, s)
    # base 116, 252+ neutral-ish: 116 at lvl50 with 252 evs + timid = ~178
    assert speed is not None and 170 <= speed <= 185
    eff = effective_speed(whip, s, tailwind=True)
    assert eff["speed"] == speed * 2