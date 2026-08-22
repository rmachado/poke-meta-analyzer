"""Counter matrix — deterministic: for each threat, rank the observed meta pool
for attackers that KO it and survive its return fire.

The per-candidate analysis lives in :func:`analyze_candidate` so both the
counter matrix and the ``matchup_profile`` LLM tool rank on identical calcs.
"""
from __future__ import annotations

from collections import defaultdict

from app.engine.damage import calc_damage
from app.engine.speed import base_speed
from app.engine.stats import stat_at_level
from app.models.domain import Pokemon
from app.models.threat import CounterMatrix, CounterOption, MetaThreat, ThreatCounter
from app.refs.store import get_store

# offensive natures by preferred stat
_BOOST = {"atk": "Adamant", "spa": "Modest", "spe": "Timid"}


def pool_set(pokemon: Pokemon) -> Pokemon:
    """Give a Pokémon an aggressive benchmark spread for counter calcs."""
    store = get_store()
    stats = store.base_stats_for(pokemon)
    if not stats:
        return pokemon
    spread = Pokemon(
        id=pokemon.id, name=pokemon.name, types=pokemon.types or store.types_for(pokemon),
        item=pokemon.item, ability=pokemon.ability,
        is_mega=pokemon.is_mega, moves=pokemon.moves[:4],
    )
    if stats.spa > stats.atk:
        spread.evs = {"spa": 252, "spe": 252, "hp": 4}
        spread.nature = _BOOST["spa"] if stats.spe < 100 else "Timid"
    else:
        spread.evs = {"atk": 252, "spe": 252, "hp": 4}
        spread.nature = _BOOST["atk"] if stats.spe < 100 else "Timid"
    if stats.spe >= 100:
        spread.nature = "Timid" if stats.spa > stats.atk else "Adamant"
    return spread


def analyze_candidate(cand: Pokemon, threat_mon: Pokemon, store) -> dict:
    """Deterministic matchup analysis of one candidate vs one threat.

    Returns the candidate's best offensive move/damage/KO, the threat's best
    return move/damage plus a survive verdict, and the speed comparison.
    Shared by the counter matrix and the ``matchup_profile`` tool.
    """
    best = None
    best_move = ""
    for move in cand.moves:
        res = calc_damage(cand, threat_mon, move, store)
        if res and res.ranges:
            if best is None or res.best.max > best.best.max:
                best = res
                best_move = move

    threat_best = None
    threat_best_move = ""
    for move in threat_mon.moves:
        res = calc_damage(threat_mon, cand, move, store)
        if res and res.ranges and res.effectiveness > 0:
            if threat_best is None or res.best.max > threat_best.best.max:
                threat_best = res
                threat_best_move = move

    cand_hp_base = store.base_stats_for(cand)
    hp = 0
    if cand_hp_base:
        hp = stat_at_level(cand_hp_base.hp, cand.evs.get("hp", 0), hp=True)
    survive = "always"
    if threat_best:
        survive = "always" if threat_best.best.max < hp else (
            "often" if threat_best.best.min < hp else "never")

    c_speed = base_speed(cand, store)
    t_speed = base_speed(threat_mon, store)
    speed_note = ""
    speed_tier = 2  # slower
    if c_speed is not None and t_speed is not None:
        if c_speed > t_speed:
            speed_note = "outspeeds"
            speed_tier = 0
        elif c_speed == t_speed:
            speed_note = "speed tie"
            speed_tier = 1
        else:
            speed_note = "slower"
            speed_tier = 2

    return {
        "best": best,
        "best_move": best_move,
        "threat_best": threat_best,
        "threat_best_move": threat_best_move,
        "hp": hp,
        "survive": survive,
        "speed_note": speed_note,
        "speed_tier": speed_tier,
    }


def build_counter_matrix(
    threats: list[MetaThreat],
    pool: list[Pokemon],
    usage: dict[str, float] | None = None,
) -> CounterMatrix:
    """``pool`` is the set of mons (with sets) available to build with.

    ``usage`` maps a display name -> observed meta usage percent (used to rank
    meta-relevant counters above obscure niche options). Monsters absent from
    the map are treated as unranked (usage 0).
    """
    store = get_store()
    usage = usage or {}
    # dedupe pool by (name, is_mega)
    seen: set[tuple[str, bool]] = set()
    unique_pool: list[Pokemon] = []
    for p in pool:
        key = (p.display_name, p.is_mega)
        if key in seen:
            continue
        seen.add(key)
        unique_pool.append(p)

    entries: list[ThreatCounter] = []
    for threat in threats:
        threat_mon = threat.set_frequency.pokemon
        threat_mon = pool_set(threat_mon)
        scored: list[tuple[tuple, CounterOption]] = []
        for candidate in unique_pool:
            if candidate.display_name == threat_mon.display_name:
                continue
            cand = pool_set(candidate)
            analysis = analyze_candidate(cand, threat_mon, store)
            best = analysis["best"]
            best_move = analysis["best_move"]
            if best is None or best.effectiveness <= 0:
                continue
            ko = best.ko_text
            survive = analysis["survive"]
            speed_note = analysis["speed_note"]
            speed_tier = analysis["speed_tier"]
            if not ko and not (best.effectiveness >= 2):
                continue

            # rankable facets for the composite score
            ko_tier = 0 if ko == "OHKO" else (1 if ko == "2HKO" else 2)
            survive_tier = {"always": 0, "often": 1, "never": 2}.get(survive, 2)
            damage_max = best.best.max
            usage_pct = usage.get(cand.display_name, 0.0)

            score = (ko_tier, -usage_pct, survive_tier, speed_tier, -damage_max)
            scored.append(
                (
                    score,
                    CounterOption(
                        pokemon=cand.display_name,
                        roles=_roles_for(cand, best_move),
                        reasoning=f"{best_move} ({ko or 'no KO'}) → hits {best.best.display}",
                        ko_after=ko or (f"{best.best.display} dmg"),
                        survives=survive,
                        calc_note=speed_note,
                        usage_percent=usage_pct,
                    ),
                )
            )
        scored.sort(key=lambda s: s[0])
        counters = [opt for _score, opt in scored]
        entries.append(ThreatCounter(threat_name=threat_mon.display_name, counters=counters[:12]))

    return CounterMatrix(regulation_id="", entries=[e for e in entries if e.counters])


def _roles_for(pokemon: Pokemon, move: str) -> list[str]:
    return ["attacker"]