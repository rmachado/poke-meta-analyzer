"""Speed tier computation (Level 50)."""
from __future__ import annotations

from typing import Optional

from app.models.domain import Pokemon
from app.refs.store import RefStore
from app.engine.stats import nature_multipliers, stat_at_level

# abilities that modify speed conditionally
SPEED_ABILITIES = {
    "Swift Swim": ("rain", 2.0), "Chlorophyll": ("sun", 2.0),
    "Sand Rush": ("sand", 2.0), "Slush Rush": ("snow", 2.0),
    "Unburden": ("unburden", 2.0),  # consumed item
    "Gale Wings": ("gale_wings", 2.0),  # flying priority (approx, treat as speed 1 priority)
    "Surge Surfer": ("electric_terrain", 2.0),
}

# speed-boosting items
SPEED_ITEM = {"Choice Scarf": 1.5}


def base_speed(pokemon: Pokemon, store: RefStore) -> Optional[int]:
    base = store.base_stats_for(pokemon)
    if not base:
        return None
    mults = nature_multipliers(pokemon.nature) if pokemon.nature else {}
    ivs = pokemon.ivs or {}
    speed = stat_at_level(
        base.spe, pokemon.evs.get("spe", 0), iv=ivs.get("spe", 31),
        nature_mult=mults.get("spe", 1.0),
    )
    item_mult = SPEED_ITEM.get(pokemon.item, 1.0)
    return int(speed * item_mult)


def effective_speed(
    pokemon: Pokemon, store: RefStore, *, weather: str = "",
    tailwind: bool = False, trick_room: bool = False,
) -> Optional[dict]:
    """Return {speed, tailwind, trick_room} for a Pokémon in a given state."""
    speed = base_speed(pokemon, store)
    if speed is None:
        return None
    tw = False
    tr = False
    for ability in store.abilities_for(pokemon):
        cond, mult = SPEED_ABILITIES.get(ability, (None, 1.0))
        if cond in ("rain", "sun", "sand", "snow") and weather == cond:
            speed *= mult
    if tailwind:
        speed *= 2
        tw = True
    if trick_room:
        tr = True
    return {"speed": int(speed), "tailwind": tw, "trick_room": tr}
