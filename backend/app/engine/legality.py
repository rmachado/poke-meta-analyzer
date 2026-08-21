"""Deterministic legality enforcement for generated teams.

Builds allowlists from three sources, regulation-aware:
  * champions_roster.json            — species legal in the regulation
  * items.json / moves.json / abilities.json — items/moves/abilities that exist
  * learnsets.json + regulation extras — move legality per species

Used by builders to hard-fail teams that break the format instead of trusting
the LLM's memory.
"""
from __future__ import annotations

import difflib
import json
import re
from functools import lru_cache

from app.config import REGULATIONS_DIR
from app.models.domain import Pokemon, Team
from app.refs.store import get_store


@lru_cache(maxsize=16)
def _regulation(regulation_id: str) -> dict:
    path = REGULATIONS_DIR / f"{regulation_id}.json"
    if not path.exists():
        return {}
    return json.loads(path.read_text(encoding="utf-8"))


@lru_cache(maxsize=16)
def _roster(regulation_id: str) -> tuple[set, set, set, dict]:
    """Return (lowercase names, ids, mega lowercase names, canonical names).

    The fourth element maps a lowercase name to its canonical display spelling
    (e.g. 'mega alakazam' -> 'Mega Alakazam', 'rotom-wash' -> 'Rotom-Wash'),
    used to restore correct casing when fuzzy-matching typos.

    Names include every selectable FORM of each legal species (Rotom-Wash,
    Ninetales-Alola, Basculegion ♀, …), derived from the sprite/id refs, so the
    model is never told a real selectable form is illegal.
    """
    store = get_store()
    reg = _regulation(regulation_id)
    path = REGULATIONS_DIR.parent / "refs" / "champions_roster.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    available = [r["name"] for r in data.get("available", [])]
    megas = [r["name"] for r in data.get("mega_forms", [])]
    names: set = set()
    ids: set = set()
    canonical: dict[str, str] = {}
    for n in available:
        low = n.lower()
        names.add(low)
        canonical.setdefault(low, n)
        info = store.pokemon_names.get(re.sub(r"[^a-z0-9]+", "", n.lower()))
        if info:
            ids.add(info["id"])
    # selectable forms of the legal species (regional/gender/appliance/etc.)
    for base_norm, forms in store.selectable_forms(available).items():
        for f in forms:
            low = f["name"].lower()
            names.add(low)
            canonical.setdefault(low, f["name"])
            ids.add(f["id"])
            # suffix spellings of gendered forms: 'Basculegion-F' / 'Basculegion-M'
            m = re.search(r"(♂|♀)$", f["name"])
            if m:
                suf = "m" if m.group(1) == "♂" else "f"
                names.add(f"{base_norm}-{suf}")
                canonical.setdefault(f"{base_norm}-{suf}", f["name"])
    extra_roster = reg.get("roster", [])
    for n in extra_roster:
        low = str(n).lower()
        names.add(low)
        canonical.setdefault(low, str(n))
    return names, ids, {m.lower() for m in megas}, canonical


def _base_name(name: str) -> str:
    """Strip a 'Mega ' prefix, X/Y/Z form suffix, and gender markers."""
    s = name
    if s.lower().startswith("mega "):
        s = s[5:]
    s = re.sub(r"\b[XZY]\b$", "", s.strip())
    s = re.sub(r"[♂♀]|-(?:m|f)(?:ale|emale)?$", "", s.strip(), flags=re.I)
    return s.strip()


class LegalValidator:
    """Regulation-aware legality checks + safe repairs."""

    def __init__(self, regulation_id: str = ""):
        if not regulation_id:
            from app.config import get_settings

            regulation_id = get_settings().default_regulation
        self.regulation_id = regulation_id
        self.reg = _regulation(self.regulation_id)
        (self.available_names, self.available_ids, self.mega_names,
         self._canonical_names) = _roster(self.regulation_id)
        self.store = get_store()
        self._extra_moves = {
            k.lower(): {re.sub(r"[^a-z0-9]+", "", m.lower()) for m in v}
            for k, v in self.reg.get("extra_moves", {}).items()
        }
        self._extra_items = {re.sub(r"[^a-z0-9]+", "", i.lower()) for i in self.reg.get("extra_items", [])}
        self._extra_abilities = {a.lower() for a in self.reg.get("extra_abilities", [])}

    # ------------------------------------------------------------ helpers
    def _closest_species(self, name: str) -> str | None:
        """Closest legal base species (canonical display casing) or None."""
        cands = sorted(self.available_names | {m.replace("mega ", "") for m in self.mega_names})
        match = difflib.get_close_matches(name.lower(), cands, n=1, cutoff=0.75)
        if not match:
            return None
        return self._canonical_names.get(match[0], match[0])

    def _stone_for(self, species_name: str) -> str | None:
        base = re.sub(r"[^a-z0-9]+", "", _base_name(species_name).lower())
        for item_key, entry in self.store.items.items():
            users = entry.get("item_user") or []
            for u in users:
                if re.sub(r"[^a-z0-9]+", "", u.lower()) == base:
                    return entry.get("name") or item_key
        return None

    def _mega_stone(self, item: str) -> dict | None:
        entry = self.store.item(item)
        if entry and entry.get("mega_stone"):
            return entry
        return None

    # ------------------------------------------------------------ checks
    def move_legal(self, pokemon: Pokemon, move: str) -> bool:
        if self.store.move(move) is None:
            return False
        species = _base_name(pokemon.name or pokemon.id)
        extra = self._extra_moves.get(species.lower())
        if extra and re.sub(r"[^a-z0-9]+", "", move.lower()) in extra:
            return True
        return self.store.learnset_has(pokemon, move)

    def item_legal(self, pokemon: Pokemon) -> str | None:
        """Return an issue message or None if the held item is legal."""
        item = pokemon.item
        if not item:
            return None
        keyb = re.sub(r"[^a-z0-9]+", "", item.lower())
        if self.store.item(item) is None:
            if keyb not in self._extra_items:
                return f"item '{item}' does not exist"
            return None
        stone = self._mega_stone(item)
        if stone is None:
            return None
        # it's a Mega Stone: the holder must be able to use it
        base = re.sub(r"[^a-z0-9]+", "", _base_name(pokemon.name or pokemon.id).lower())
        for u in stone.get("item_user", []):
            if re.sub(r"[^a-z0-9]+", "", u.lower()) == base:
                if (pokemon.name or "").lower() not in self.available_names and \
                   (pokemon.name or "").lower() not in self.mega_names:
                    if pokemon.id not in self.available_ids and base not in {
                        re.sub(r"[^a-z0-9]+", "", n.lower()) for n in self.available_names}:
                        return f"Mega Stone '{item}' belongs to {u}, which is not in the roster"
                return None
        return f"Mega Stone '{item}' cannot be held by {pokemon.name or pokemon.id}"

    def ability_legal(self, pokemon: Pokemon) -> bool:
        if not pokemon.ability:
            return True
        if pokemon.ability.lower() in self._extra_abilities:
            return True
        if self.store.abilities.get(re.sub(r"[^a-z0-9]+", "", pokemon.ability.lower())) is None:
            return False
        allowed = {a.lower() for a in self.store.abilities_for(pokemon)}
        if pokemon.is_mega or (pokemon.name or "").lower().startswith("mega "):
            # For megas we may legitimately specify the BASE form's ability
            # (e.g. Intimidate on Mega Mawile): the base can have multiple
            # possible abilities while the mega itself has only one, and it's
            # standard convention to list the pre-Evo ability.
            base = pokemon.model_copy(deep=True)
            base.is_mega = False
            if base.name.lower().startswith("mega "):
                base.name = _base_name(base.name)
            allowed |= {a.lower() for a in self.store.abilities_for(base)}
        return pokemon.ability.lower() in allowed

    def species_legal(self, pokemon: Pokemon) -> tuple[bool, str]:
        """(ok, canonical display name) — auto-repairs typos when possible."""
        name = (pokemon.name or "").strip()
        if not name:
            return False, ""
        low = name.lower()
        if pokemon.is_mega or name.lower().startswith("mega "):
            if low in self.mega_names:
                return True, name
            base = _base_name(name)
            if base.lower() in self.available_names:
                return True, f"Mega {base}"  # legal as long as a stone matches
            closest = self._closest_species(base)
            if closest:
                return False, f"Mega {closest}"  # repairable
            return False, ""
        if low in self.available_names:
            return True, name
        if pokemon.id in self.available_ids:
            return True, name
        if pokemon.id and pokemon.id.lower() in self.available_names:
            return True, name
        closest = self._closest_species(name)
        if closest:
            return True, closest
        return False, ""

    # ------------------------------------------------------------ report
    def legality_report(self, team: Team) -> list[str]:
        """Return concrete, actionable legality issues (no auto-fixing).

        Each string is phrased so the LLM can correct it directly, e.g.
        "'Will-O-Wisp' is not a legal move for Gengar"; empty = fully legal.
        """
        issues = []
        for p in team.pokemon:
            name = p.name or p.id or "?"
            ok, canonical = self.species_legal(p)
            if not ok:
                if canonical:
                    issues.append(
                        f"'{name}' is not a Recognized species. If you meant "
                        f"'{canonical}', use exactly that name."
                    )
                else:
                    issues.append(
                        f"'{name}' is NOT in the legal roster. Pick a Pokémon from "
                        "the AVAILABLE ROSTER provided."
                    )
                continue  # without a valid species, move/item checks are meaningless
            if (p.name or "").lower() != canonical.lower() and canonical:
                issues.append(
                    f"Rename '{p.name}' to '{canonical}' (the legal spelling)."
                )
            # item
            msg = self.item_legal(p)
            if msg:
                issues.append(f"{canonical}'s item: {msg}.")
            # moves
            for m in p.moves:
                if not self.move_legal(p, m):
                    issues.append(
                        f"'{m}' is not a legal move for {canonical}. Replace it with "
                        "a legal move from its learnset."
                    )
            # ability
            if p.ability and not self.ability_legal(p):
                issues.append(
                    f"'{p.ability}' is not a legal ability for {canonical}. "
                    "Use one of its real abilities."
                )
        issues += self.team_issues(team)
        return issues

    # ------------------------------------------------------------ repair
    def repair_pokemon(self, pokemon: Pokemon) -> list[str]:
        """Fix what's safe to fix in place; return a list of changes made."""
        changes = []
        ok, canonical = self.species_legal(pokemon)
        if not ok:
            if canonical:
                pokemon.name = canonical
                pokemon.is_mega = canonical.lower().startswith("mega ")
                changes.append(f"species -> {canonical}")
            else:
                changes.append("species illegal")
                return changes
        elif canonical and (pokemon.name or "").lower() != canonical.lower():
            # recognized but mis-spelled: repair the typo so the team isn't dropped
            pokemon.name = canonical
            pokemon.is_mega = canonical.lower().startswith("mega ")
            changes.append(f"species -> {canonical}")
        # resolve id from the canonical name (gender-aware so a female form
        # keeps its gendered id, e.g. '902-f')
        if not pokemon.id or pokemon.id not in self.available_ids:
            info = self.store.resolve_name(pokemon.name, pokemon.gender or None)
            if info:
                pokemon.id = info["id"]

        # item
        msg = self.item_legal(pokemon)
        if msg:
            changed = pokemon.item
            pokemon.item = ""
            changes.append(f"item dropped ({changed})")
        elif pokemon.item and self._mega_stone(pokemon.item) and not pokemon.is_mega:
            pokemon.is_mega = True

        if pokemon.is_mega and not pokemon.item:
            # mega without a legal stone: convert to base form
            pokemon.is_mega = False

        # moves
        kept = []
        for m in pokemon.moves:
            if self.move_legal(pokemon, m):
                kept.append(m)
            else:
                changes.append(f"move dropped ({m})")
        # fall back to the universal move rather than re-adding a dropped
        # (illegal) move, which previously made the team permanently illegal
        pokemon.moves = kept[:4] or ["Protect"]

        # ability
        if pokemon.ability and not self.ability_legal(pokemon):
            changes.append(f"ability dropped ({pokemon.ability})")
            pokemon.ability = ""
        return changes

    def team_issues(self, team: Team) -> list[str]:
        """Whole-team format checks (size, dupes, single mega)."""
        issues = []
        if len(team.pokemon) != 6:
            issues.append(f"team has {len(team.pokemon)} Pokémon (must be 6)")
        # duplicate species: 'Mega X' and base 'X' are the SAME species, so
        # compare by base name (mega prefix stripped)
        def _base_species(p) -> str:
            return _base_name(p.name or p.id).strip().lower()
        names = [_base_species(p) for p in team.pokemon]
        dupes = {n for n in names if names.count(n) > 1}
        if dupes:
            issues.append(f"duplicate Pokémon: {', '.join(sorted(dupes))}")
        not_legal = [p.name for p in team.pokemon if not p.name]
        if not_legal:
            issues.append("unresolvable Pokémon present")
        return issues