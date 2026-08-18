"""Lightweight deterministic damage calculator.

Implements the gen 6+ damage formula with the modifiers most relevant to the
Champions metagame. The result feeds the counter matrix (which mons KO/2HKO
which threats), so a reasonable subset of ability/item/weather effects is
enough — the engine stays extensible via the modifier tables below.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Optional

from app.models.domain import Pokemon
from app.refs.store import RefStore
from app.engine.stats import nature_multipliers, stat_at_level

# ---- ability modifiers applied to damage ------------------------------------
ABILITY_MULT = {
    "Adaptability": 1.33,  # STAB 2.0 instead of 1.5
    "Huge Power": 2.0, "Pure Power": 2.0,
    "Tough Claws": 1.3,  # contact moves only (handled via flags)
    "Technician": 1.5,   # power <= 60
    "Sheer Force": 1.3,  # moves with secondary effects
    "Guts": 1.5,         # physical, attacker statused
    "Flash Fire": 2.0,   # after fire immunity; treated as boost when active
    "Pixilate": 1.2, "Aerilate": 1.2, "Refrigerate": 1.2,
    "Fairy Aura": 1.33, "Dark Aura": 1.33,
    "Sniper": 1.5,       # on critical
    "Analytic": 1.3,     # moving last (approximate)
    "Greninja Protean": 1.0,
}

# ---- item modifiers ---------------------------------------------------------
ITEM_MULT = {
    "Choice Band": 1.5, "Choice Specs": 1.5, "Life Orb": 1.3,
    "Expert Belt": 1.2, "Muscle Band": 1.1, "Wise Glasses": 1.1,
    "Choice Scarf": 1.0,
    "Black Glasses": 1.2, "Silver Powder": 1.2, "Spell Tag": 1.2,
    "Soft Sand": 1.2, "Never-Melt Ice": 1.2, "Charcoal": 1.2,
    "Miracle Seed": 1.2, "Magnet": 1.2, "Sharp Beak": 1.2,
    "Poison Barb": 1.2, "Dragon Fang": 1.2, "Metronome": 1.0,
    "Fairy Feather": 1.2,
    "Rocky Helmet": 1.0, "Sitrus Berry": 1.0, "Focus Sash": 1.0,
    "Leftovers": 1.0, "Light Clay": 1.0, "Assault Vest": 1.0,
    "Air Balloon": 1.0,
}

# stat-boosting items considered when computing stats
STAT_ITEM_MULT = {
    "Choice Band": ("atk", 1.5), "Choice Specs": ("spa", 1.5),
    "Assault Vest": ("spd", 1.5),
}

TYPE_ITEM_MATCH = {
    "Black Glasses": "Dark", "Silver Powder": "Bug", "Spell Tag": "Ghost",
    "Soft Sand": "Ground", "Never-Melt Ice": "Ice", "Charcoal": "Fire",
    "Miracle Seed": "Grass", "Magnet": "Electric", "Sharp Beak": "Flying",
    "Poison Barb": "Poison", "Dragon Fang": "Dragon", "Fairy Feather": "Fairy",
    "Mystic Water": "Water", "Expert Belt": None,
}


@dataclass
class DamageRange:
    min: int
    max: int
    stabs: bool = False

    @property
    def display(self) -> str:
        return f"{self.min}-{self.max}"


@dataclass
class CalcResult:
    ranges: list[DamageRange]
    effectiveness: float
    ko_text: str
    note: str = ""

    @property
    def best(self) -> DamageRange:
        return self.ranges[-1]

    def would_ko(self, hp: int) -> bool:
        return any(r.min >= hp for r in self.ranges)


def _contact(move: dict) -> bool:
    return bool(move.get("flags", {}).get("contact"))


def _has_secondary(move: dict) -> bool:
    return bool(move.get("secondary"))


def stat_value(pokemon: Pokemon, base: dict, key: str, store: RefStore) -> int:
    """Effective stat including nature/EV/IV plus item boosts."""
    ivs = pokemon.ivs or {}
    mults = nature_multipliers(pokemon.nature) if pokemon.nature else {k: 1.0 for k in ("atk", "def", "spa", "spd", "spe")}
    value = stat_at_level(
        base.get(key, 0), pokemon.evs.get(key, 0),
        iv=ivs.get(key, 31), nature_mult=mults.get(key, 1.0), hp=(key == "hp"),
    )
    stat_item = STAT_ITEM_MULT.get(pokemon.item)
    if stat_item and stat_item[0] == key:
        value = int(value * stat_item[1])
    return value


def calc_damage(
    attacker: Pokemon,
    defender: Pokemon,
    move_name: str,
    store: RefStore,
    *,
    weather: str = "",
    critical: bool = False,
    spread: bool = False,
    attacker_boost: dict | None = None,
    defender_boost: dict | None = None,
) -> CalcResult | None:
    """Compute damage of ``move_name`` from attacker onto defender.

    ``attacker_boost``/``defender_boost`` are dicts of {stat: stage} for
    attack boosts / defensive boosts (e.g. Nasty Plot, Swords Dance).
    """
    move = store.move(move_name)
    if not move:
        return None
    if move.get("category") == "Status":
        return None

    atk_base = store.base_stats_for(attacker)
    def_base = store.base_stats_for(defender)
    if not atk_base or not def_base:
        return None
    atk_base = atk_base.model_dump(by_alias=True)
    def_base = def_base.model_dump(by_alias=True)

    power = move.get("basePower") or 0
    if power <= 0:
        return None
    if move_name == "Last Respects":
        power = 50  # neutral baseline; stacks per faint
    elif move_name == "Electro Shot" and weather == "rain":
        power = 130

    category = move.get("category", "Physical").lower()
    if category == "physical":
        atk = stat_value(attacker, atk_base, "atk", store)
        dfn = stat_value(defender, def_base, "def", store)
    else:
        atk = stat_value(attacker, atk_base, "spa", store)
        dfn = stat_value(defender, def_base, "spd", store)

    # stat stages (simple: +1 = x1.5, +2 = x2)
    stages = {"atk": 1.0, "spa": 1.0, "def": 1.0, "spd": 1.0}
    for boost, factor in ((attacker_boost, 1), (defender_boost, -1)):
        if not boost:
            continue
        for stat, stage in boost.items():
            if stat in stages:
                stages[stat] *= (1.5 ** (stage * factor))
    atk = int(atk * stages["atk" if category == "physical" else "spa"])
    dfn = int(dfn * stages["def" if category == "physical" else "spd"])

    # ---- base formula -------------------------------------------------------
    level = attacker.level or 50
    base = ((2 * level) // 5 + 2) * power * atk // dfn // 50
    base = base + 2

    # ---- modifiers ----------------------------------------------------------
    mult = 1.0
    stabs = False
    atk_types = store.types_for(attacker)
    if move.get("type") in atk_types:
        stab = 1.5
        if "Adaptability" in store.abilities_for(attacker):
            stab = 2.0
        mult *= stab
        stabs = True

    eff = store.type_effectiveness(move.get("type", ""), store.types_for(defender))
    mult *= eff if eff > 0 else 0

    abilities = store.abilities_for(attacker)
    for ability in abilities:
        if ability == "Tough Claws" and _contact(move):
            mult *= 1.3
        elif ability == "Technician" and power <= 60:
            mult *= 1.5
        elif ability in ("Pixilate", "Refrigerate", "Aerilate") and move.get("type") == "Normal":
            mult *= 1.2
        elif ability == "Fairy Aura" and move.get("type") == "Fairy":
            mult *= 1.33
        elif ability == "Dark Aura" and move.get("type") == "Dark":
            mult *= 1.33

    # item
    item = attacker.item
    if item in ITEM_MULT:
        mult *= ITEM_MULT[item]
    if item in TYPE_ITEM_MATCH:
        t = TYPE_ITEM_MATCH[item]
        if t and t == move.get("type"):
            mult *= 1.2

    # weather
    if weather == "sun":
        if move.get("type") == "Fire":
            mult *= 1.5
        elif move.get("type") == "Water":
            mult *= 0.5
    elif weather == "rain":
        if move.get("type") == "Water":
            mult *= 1.5
        elif move.get("type") == "Fire":
            mult *= 0.5

    # spread / burn / protect bypass / crit
    if spread:
        mult *= 0.75
    burn_halves = False  # attacker burn status not modeled here
    if critical:
        mult *= 1.5

    mult = max(mult, 0.0)
    full = base * mult
    if critical:
        full *= 1.5
    lo = int(full * 0.85) * (1 if critical else 1)
    hi = int(full)
    full_roll = hi

    hp = stat_value(defender, def_base, "hp", store)
    r = DamageRange(min=max(lo, 0), max=max(hi, 0), stabs=stabs)
    ko = "OHKO" if r.min >= hp else ("2HKO" if r.min * 2 >= hp else "")
    return CalcResult(ranges=[r], effectiveness=eff, ko_text=ko)


def effective_types(store: RefStore) -> dict:
    return store.type_chart
