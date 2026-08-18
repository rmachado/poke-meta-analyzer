"""Threat model builder — aggregates selected meta teams into threats + archetypes."""
from __future__ import annotations

from collections import Counter, defaultdict

from app.models.domain import Pokemon, Team
from app.models.threat import Archetype, MetaThreat, ThreatModel


def _most_common_set(occurrences: list[Pokemon]) -> Pokemon:
    """Build a representative set from observed variants (majority item/ability, top moves)."""
    rep = Pokemon()
    items = Counter(p.item for p in occurrences if p.item)
    abilities = Counter(p.ability for p in occurrences if p.ability)
    natures = Counter(p.nature for p in occurrences if p.nature)
    move_counter: Counter[str] = Counter()
    for p in occurrences:
        move_counter.update(p.moves)
    rep.id = occurrences[0].id
    rep.name = occurrences[0].display_name
    rep.item = items.most_common(1)[0][0] if items else ""
    rep.ability = abilities.most_common(1)[0][0] if abilities else ""
    rep.nature = natures.most_common(1)[0][0] if natures else ""
    rep.is_mega = occurrences[0].is_mega
    # take top 4 moves
    rep.moves = [m for m, _ in move_counter.most_common(4)]
    # default offensive spread (max speed + main attacking stat)
    from app.refs.store import get_store

    stats = get_store().base_stats_for(rep)
    if stats:
        if stats.spa > stats.atk:
            rep.evs = {"spa": 252, "spe": 252, "hp": 4}
            rep.nature = rep.nature or "Modest"
        else:
            rep.evs = {"atk": 252, "spe": 252, "hp": 4}
            rep.nature = rep.nature or "Adamant"
    return rep


def build_threat_model(
    teams: list[Team],
    regulation_id: str,
    date_range: str,
    top_threats: int = 15,
) -> ThreatModel:
    by_name: dict[str, list[Pokemon]] = defaultdict(list)
    for team in teams:
        for p in team.pokemon:
            by_name[p.display_name].append(p)

    # usage: teams_used_on + set
    threats: list[MetaThreat] = []
    for name, occurrences in by_name.items():
        rep = _most_common_set(occurrences)
        threats.append(
            MetaThreat(
                set_frequency=_to_set_freq(rep, occurrences),
                teams_used_on=len(occurrences),
            )
        )
    threats.sort(key=lambda t: t.teams_used_on, reverse=True)

    # archetypes: recurring full-team compositions
    comp_counter: Counter[tuple[str, ...]] = Counter()
    comp_teams: dict[tuple[str, ...], list[Team]] = defaultdict(list)
    for team in teams:
        key = tuple(sorted(team.pokemon_names))
        comp_counter[key] += 1
        comp_teams[key].append(team)

    archetypes = []
    for key, count in comp_counter.most_common(8):
        sample = comp_teams[key][0]
        archetypes.append(
            Archetype(
                name=" / ".join(key),
                team=sample,
                usage_count=count,
                threats=list(key),
            )
        )

    return ThreatModel(
        regulation_id=regulation_id,
        date_range=date_range,
        threats=threats[:top_threats],
        archetypes=archetypes,
        source_teams=teams,
    )


def _to_set_freq(rep: Pokemon, occurrences: list[Pokemon]):
    from app.models.domain import SetFrequency

    n = len(occurrences)
    moves = Counter()
    for p in occurrences:
        moves.update(p.moves)
    total = sum(moves.values()) or 1
    return SetFrequency(
        pokemon=rep,
        usage_percent=round(len(occurrences) * 100 / 60, 2),
        item_percent=round(sum(1 for p in occurrences if p.item == rep.item) * 100 / n, 1),
        ability_percent=round(sum(1 for p in occurrences if p.ability == rep.ability) * 100 / n, 1),
        move_percents={m: round(c * 100 / total, 1) for m, c in moves.most_common(4)},
    )
