"""RefStore — deterministic, regulation-aware mechanics reference.

Loads bundled JSON snapshots from ``data/refs/``:
  * pokemon.json      — canonical [{id, name}] roster names (LabMaus)
  * pokedex.json      — Showdown SV pokedex (types, baseStats, abilities, forms)
  * moves.json        — Showdown SV moves (type, power, category, priority…)
  * typechart.json    — 18x18 type effectiveness matrix
  * abilities.json    — ability names (Showdown)
  * items.json        — item names (Showdown)
  * champions_overrides.json — Champions-specific forms/megas (Serebii)

All lookups are by normalized name / canonical id, so a future regulation is
just a data update — no code changes.
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Optional

from app.config import REFS_DIR
from app.models.domain import Pokemon, StatLine

TYPE_CHART_ORDER = [
    "Normal", "Fire", "Water", "Electric", "Grass", "Ice", "Fighting", "Poison",
    "Ground", "Flying", "Psychic", "Bug", "Rock", "Ghost", "Dragon", "Dark",
    "Steel", "Fairy",
]

DEFAULT_TYPE_CHART = {
    "Normal": {"Rock": 0.5, "Ghost": 0, "Steel": 0.5},
    "Fire": {"Fire": 0.5, "Water": 0.5, "Grass": 2, "Ice": 2, "Bug": 2, "Rock": 0.5, "Dragon": 0.5, "Steel": 2},
    "Water": {"Fire": 2, "Water": 0.5, "Grass": 0.5, "Ground": 2, "Rock": 2, "Dragon": 0.5},
    "Electric": {"Water": 2, "Electric": 0.5, "Grass": 0.5, "Ground": 0, "Flying": 2, "Dragon": 0.5},
    "Grass": {"Fire": 0.5, "Water": 2, "Grass": 0.5, "Poison": 0.5, "Ground": 2, "Flying": 0.5, "Bug": 0.5, "Rock": 2, "Dragon": 0.5, "Steel": 0.5},
    "Ice": {"Fire": 0.5, "Water": 0.5, "Grass": 2, "Ice": 0.5, "Ground": 2, "Flying": 2, "Dragon": 2, "Steel": 0.5},
    "Fighting": {"Normal": 2, "Ice": 2, "Poison": 0.5, "Flying": 0.5, "Psychic": 0.5, "Bug": 0.5, "Rock": 2, "Ghost": 0, "Dark": 2, "Steel": 2, "Fairy": 0.5},
    "Poison": {"Grass": 2, "Poison": 0.5, "Ground": 0.5, "Rock": 0.5, "Ghost": 0.5, "Steel": 0, "Fairy": 2},
    "Ground": {"Fire": 2, "Electric": 2, "Grass": 0.5, "Poison": 2, "Flying": 0, "Bug": 0.5, "Rock": 2, "Steel": 2},
    "Flying": {"Electric": 0.5, "Grass": 2, "Fighting": 2, "Bug": 2, "Rock": 0.5, "Steel": 0.5},
    "Psychic": {"Fighting": 2, "Poison": 2, "Psychic": 0.5, "Dark": 0, "Steel": 0.5},
    "Bug": {"Fire": 0.5, "Grass": 2, "Fighting": 0.5, "Poison": 0.5, "Flying": 0.5, "Psychic": 2, "Ghost": 0.5, "Dark": 2, "Steel": 0.5, "Fairy": 0.5},
    "Rock": {"Fire": 2, "Ice": 2, "Fighting": 0.5, "Ground": 0.5, "Flying": 2, "Bug": 2, "Steel": 0.5},
    "Ghost": {"Normal": 0, "Psychic": 2, "Ghost": 2, "Dark": 0.5},
    "Dragon": {"Dragon": 2, "Steel": 0.5, "Fairy": 0},
    "Dark": {"Fighting": 0.5, "Psychic": 2, "Ghost": 2, "Dark": 0.5, "Fairy": 0.5},
    "Steel": {"Fire": 0.5, "Water": 0.5, "Electric": 0.5, "Ice": 2, "Rock": 2, "Steel": 0.5, "Fairy": 2},
    "Fairy": {"Fire": 0.5, "Fighting": 2, "Poison": 0.5, "Dragon": 2, "Dark": 2, "Steel": 0.5},
}

# Mega-stone -> species key in Showdown/overrides data
MEGA_ITEM_TO_FORM = {
    "Charizardite X": "charizardmegax",
    "Charizardite Y": "charizardmegay",
    "Blastoisinite": "blastoisemega",
    "Beedrillite": "beedrillmega",
    "Pidgeotite": "pidgeotmega",
    "Alakazite": "alakazammega",
    "Mawilite": "mawilemega",
    "Gengarite": "gengarmega",
    "Kangaskhanite": "kangaskhanmega",
    "Pinsirite": "pinsirmega",
    "Gyaradosite": "gyaradosmega",
    "Aerodactylite": "aerodactylmega",
    "Slowbronite": "slowbromega",
    "Steelixite": "steelixmega",
    "Scizorite": "scizormega",
    "Heracronite": "heracrossmega",
    "Houndoominite": "houndoommega",
    "Tyranitarite": "tyranitarmega",
    "Sceptilite": "sceptilemega",
    "Blazikenite": "blazikenmega",
    "Swampertite": "swampertmega",
    "Gardevoirite": "gardevoirmega",
    "Sablenite": "sableyemega",
    "Aggronite": "aggronmega",
    "Medichamite": "medichammega",
    "Manectite": "manectricmega",
    "Sharpedonite": "sharpedomega",
    "Cameruptite": "cameruptmega",
    "Altarianite": "altariamega",
    "Banettite": "banettemega",
    "Absolite": "absolmega",
    "Glalitite": "glaliemega",
    "Metagrossite": "metagrossmega",
    "Lopunnite": "lopunnymega",
    "Garchompite": "garchompmega",
    "Lucarionite": "lucariomega",
    "Abomasite": "abomasnowmega",
    "Galladite": "gallademega",
    "Audinite": "audinomega",
    "Diancite": "dianciemega",
    "Venusaurite": "venusaurmega",
}

_MEGA_NAME_RE = re.compile(r"^(?:Mega )?([A-Za-z-]+)(?: Mega| -Mega|-Mega|megax|megay|megay|x|y)?$")


def _norm(s: str) -> str:
    """Normalize a name for matching: lowercase, keep alnum."""
    return re.sub(r"[^a-z0-9]+", "", s.lower())


class RefStore:
    """Loads and serves all mechanics reference data."""

    def __init__(self, refs_dir: Path = REFS_DIR):
        self.refs_dir = refs_dir
        self.pokemon_names: dict[str, dict] = {}   # norm name -> {"id","name"}
        self.pokedex: dict[str, dict] = {}          # key -> showdown entry
        self.moves: dict[str, dict] = {}
        self.abilities: dict[str, dict] = {}
        self.items: dict[str, dict] = {}            # key -> {name, mega_stone, item_user}
        self.learnsets: dict[str, list] = {}        # species key -> move keys
        self.type_chart: dict[str, dict[str, float]] = dict(DEFAULT_TYPE_CHART)
        self.overrides: dict[str, dict] = {}        # norm species name -> override
        self.mega_overrides: dict[str, dict] = {}   # mega stone -> override
        self.form_aliases: dict[str, str] = {}      # norm form name -> base species id
        self.load()

    # ------------------------------------------------------------------ load
    def load(self) -> None:
        self._load_pokemon_names()
        self._load("pokedex.json", "pokedex")
        self._load("moves.json", "moves")
        self._load("abilities.json", "abilities")
        self._load("items.json", "items")
        self._load("learnsets.json", "learnsets")
        self._load_typechart()
        self._load_overrides()

    def _load(self, filename: str, attr: str) -> None:
        path = self.refs_dir / filename
        if not path.exists():
            return
        data = json.loads(path.read_text(encoding="utf-8"))
        setattr(self, attr, data)

    def _load_pokemon_names(self) -> None:
        path = self.refs_dir / "pokemon.json"
        if not path.exists():
            return
        for entry in json.loads(path.read_text(encoding="utf-8")):
            self.pokemon_names[_norm(entry["name"])] = entry

    def _load_typechart(self) -> None:
        path = self.refs_dir / "typechart.json"
        if path.exists():
            self.type_chart = json.loads(path.read_text(encoding="utf-8"))

    def _load_overrides(self) -> None:
        path = self.refs_dir / "champions_overrides.json"
        if not path.exists():
            return
        data = json.loads(path.read_text(encoding="utf-8"))
        self.form_aliases = {_norm(k): v for k, v in data.get("form_aliases", {}).items()}
        for key, entry in data.get("pokemon", {}).items():
            entry = {**entry, "name": " ".join(str(entry.get("name", key)).split())}
            self.mega_overrides[_norm(key)] = entry
            self._register_mega_stone_item(key, entry)
        # species-level overrides (base stats fixes)
        for key, entry in data.get("species", {}).items():
            self.overrides[_norm(key)] = entry

    def _register_mega_stone_item(self, stone_name: str, entry: dict) -> None:
        """Ensure a Champions mega stone is a usable item for legality checks.

        Champion-only stones (e.g. 'Greninite', 'Dragalgeite') are not present
        in the Showdown items.json, so without this they'd be rejected as
        'item does not exist' and every team using those megas would be
        dropped. The override map (keyed by stone name) is the authoritative
        source: we always overwrite the loaded entry with it, which also
        self-heals stale/wrong regenerated items.json data (e.g. a Floettite
        entry pointing at 'Floette-Eternal' instead of the base 'Floette').
        """
        key = _norm(stone_name)
        if not key:
            return
        name = " ".join(str(entry.get("name", "")).split())
        if not name.lower().startswith("mega "):
            return
        base = name[5:].strip()
        if not base:
            return
        existing = {_norm(k) for k in self.items}
        existing |= {_norm(v.get("name", "")) for v in self.items.values()}
        # skip family parents: override keys like "Charizardite"/"Raichunite"
        # are the parent of the real "Charizardite X"/"Raichunite X" items
        if any(k2.startswith(key) and k2 != key for k2 in existing):
            return
        self.items[key] = {
            "name": stone_name,
            "mega_stone": {base: f"{base}-Mega"},
            "item_user": [base],
        }

    # ------------------------------------------------------------------ queries
    @property
    def available(self) -> bool:
        return bool(self.pokemon_names or self.pokedex)

    def resolve_name(self, name: str) -> Optional[dict]:
        """Resolve a display name (incl. forms) to {id, name, types?, base_stats?}."""
        key = _norm(name)
        if key in self.pokemon_names:
            return self.pokemon_names[key]
        if key in self.form_aliases:
            base_id = self.form_aliases[key]
            for entry in self.pokemon_names.values():
                if entry["id"] == base_id:
                    return entry
            return {"id": base_id, "name": name}
        # try stripping a "Mega " prefix
        if name.lower().startswith("mega "):
            base = name[5:].strip()
            return self.resolve_name(base)
        return None

    def pokemon_key(self, name: str) -> Optional[str]:
        """Find a Showdown pokedex key for a name (handles forms/megas)."""
        base = _norm(name)
        # direct hit on showdown pokedex
        for key in (base, base + "mega"):
            if key in self.pokedex:
                return key
        if base.endswith("mega"):
            for key, entry in self.pokedex.items():
                if _norm(entry.get("name", "")) == base:
                    return key
        return None

    def base_stats_for(self, pokemon: Pokemon) -> Optional[StatLine]:
        """Return effective base stats for a (possibly mega) Pokémon."""
        over = self._champion_overrides(pokemon)
        if over is not None:
            stats = over.get("stats") or over
            try:
                return StatLine(
                    hp=stats["hp"], atk=stats["atk"], def_=stats["def"],
                    spa=stats["spa"], spd=stats["spd"], spe=stats["spe"],
                )
            except (KeyError, TypeError):
                return None

        if pokemon.is_mega:
            key = MEGA_ITEM_TO_FORM.get(pokemon.item) or self.pokemon_key(pokemon.name)
        else:
            key = self.pokemon_key(pokemon.id if pokemon.id and pokemon.id.isalnum() else pokemon.name)
        if not key:
            key = self.pokemon_key(pokemon.name) or self.pokemon_key(pokemon.id)
        entry = self.pokedex.get(key or "")
        if not entry:
            return None
        stats = entry.get("baseStats", {})
        if "def" not in stats:
            stats = {**stats, "def": stats.pop("defence", 0)}
        return StatLine(**stats)

    def types_for(self, pokemon: Pokemon) -> list[str]:
        # Prefer types already attached to the object: the roster declares
        # regional-form types (e.g. Alolan Ninetales = Ice/Fairy) that differ
        # from the base species, so the attached value is authoritative.
        if pokemon.types:
            return [t.capitalize() for t in pokemon.types]
        over = self._champion_overrides(pokemon)
        if over is not None and over.get("types"):
            return [t.capitalize() for t in over["types"]]
        key = self.pokemon_key(pokemon.name) or self.pokemon_key(pokemon.id)
        entry = self.pokedex.get(key or "", {})
        types = entry.get("types", [])
        return [t.capitalize() for t in types] if isinstance(types, list) else []

    def abilities_for(self, pokemon: Pokemon) -> list[str]:
        over = self._champion_overrides(pokemon)
        if over is not None and over.get("abilities"):
            return list(over["abilities"])
        entry = self.pokedex.get(self.pokemon_key(pokemon.name) or self.pokemon_key(pokemon.id) or "", {})
        abilities = entry.get("abilities", {})
        return [a for a in abilities.values() if isinstance(a, str)]

    def move(self, name: str) -> Optional[dict]:
        if not name:
            return None
        # normalize by stripping ALL non-alnum (so "Will-O-Wisp" -> "willowisp",
        # matching the moves.json keys and the learnset keys)
        m = self.moves.get(_norm(name))
        if m is None:
            m = self.moves.get(name)
        return m

    def item(self, name: str) -> Optional[dict]:
        """Look up an item by its display name (e.g. 'Tyranitarite')."""
        if not name:
            return None
        keyy = _norm(name)
        for k, entry in self.items.items():
            if _norm(entry.get("name", "")) == keyy or _norm(k) == keyy:
                return entry
        return None

    def species_key_of(self, name: str) -> str:
        """Showdown species key for a display name (megas -> their base species)."""
        base = name
        if base.lower().startswith("mega "):
            base = base[5:].strip()
        base = re.sub(r"\b[XZY]\b$", "", base.strip())
        return _norm(base)

    def learnset_moves(self, pokemon: Pokemon) -> Optional[set]:
        """Legal move keys for a Pokémon (megas inherit the base species)."""
        key = None
        base = self.species_key_of(pokemon.name or pokemon.id)
        if pokemon.is_mega or (pokemon.name or "").lower().startswith("mega "):
            fk = MEGA_ITEM_TO_FORM.get(pokemon.item) or self.pokemon_key(pokemon.name or pokemon.id)
            entry = self.pokedex.get(fk or "")
            if entry and entry.get("baseSpecies"):
                key = _norm(entry["baseSpecies"])
        if key is None and base in self.learnsets:
            key = base
        if key is None and pokemon.id:
            base_id = _norm(pokemon.id)
            if base_id in self.learnsets:
                key = base_id
        return set(self.learnsets.get(key or "", []) or []) or None

    def learnset_has(self, pokemon: Pokemon, move_name: str) -> bool:
        moves = self.learnset_moves(pokemon)
        if moves is None:
            return True  # no learnset data -> fall back to existence check
        return _norm(move_name) in moves

    def type_effectiveness(self, attack_type: str, defender_types: list[str]) -> float:
        mult = 1.0
        chart = self.type_chart.get(attack_type, {})
        for dt in defender_types:
            mult *= chart.get(dt, 1.0)
        return mult

    # ------------------------------------------------------------- overrides
    def _champion_overrides(self, pokemon: Pokemon) -> Optional[dict]:
        """Return a champions override dict for a pokemon if one applies."""
        if pokemon.is_mega:
            key = _norm(pokemon.item) if pokemon.item else _norm("mega " + pokemon.name)
            if key in self.mega_overrides:
                return self.mega_overrides[key]
            # fallback: mega <species> by name
            for k, v in self.mega_overrides.items():
                if _norm(pokemon.name) in k:
                    return v
        else:
            base = _norm(pokemon.id or pokemon.name)
            if base in self.overrides:
                return self.overrides[base]
        return None


_store: Optional[RefStore] = None


def get_store() -> RefStore:
    global _store
    if _store is None:
        _store = RefStore()
    return _store
