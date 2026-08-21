from app.engine.legality import LegalValidator
from app.models.domain import Pokemon, Team


def _pk(name, item="", ab="", moves=None, is_mega=False, id_=""):
    return Pokemon(
        name=name, id=id_, item=item, ability=ab,
        moves=moves or ["Protect"], is_mega=is_mega,
    )


def _team(*mons):
    t = Team()
    t.pokemon = list(mons)
    return t


def _repair(validator, mon):
    validator.repair_pokemon(mon)
    return mon


# --------------------------------------------------------------- species
def test_legal_species_passes():
    v = LegalValidator("m-b")
    ok, name = v.species_legal(_pk("Tyranitar", id_="248"))
    assert ok and name == "Tyranitar"


def test_champion_mega_stone_legal():
    # regression: Champion-only stones (Greninite, Dragalgeite, ...) are not in
    # the Showdown items.json and used to be rejected as "does not exist", so a
    # Mega Greninja could never be generated. The store now registers them from
    # champions_overrides.json and item_legal accepts them.
    v = LegalValidator("m-b")
    p = _pk("Mega Greninja", id_="658", item="Greninite", ab="Protean", is_mega=True)
    assert v.item_legal(p) is None
    v.repair_pokemon(p)
    assert p.item == "Greninite"
    assert p.is_mega
    for stone, species in [
        ("Dragalgeite", "Mega Dragalge"),
        ("Scolipedite", "Mega Scolipede"),
        ("Scraftite", "Mega Scrafty"),
        ("Barbaraclite", "Mega Barbaracle"),
        ("Hawluchite", "Mega Hawlucha"),
        ("Drampite", "Mega Drampa"),
        ("Crabominablite", "Mega Crabominable"),
        ("Falinkite", "Mega Falinks"),
    ]:
        q = _pk(species, item=stone, is_mega=True)
        assert v.item_legal(q) is None, f"{stone} should be legal"


def test_illegal_species_rejected():
    v = LegalValidator("m-b")
    ok, _ = v.species_legal(_pk("Mewthree the Third"))
    assert not ok


def test_typo_species_repaired():
    v = LegalValidator("m-b")
    p = Pokemon(name="Tyranchitar")  # no id -> must be resolved by name
    ok, name = v.species_legal(p)
    assert ok and name.lower() == "tyranitar"


def test_base_form_typo_renamed_in_repair():
    # regression: species_legal returns ok=True for fuzzy matches, so repair
    # never renamed them and a stubborn typo dropped the whole team.
    v = LegalValidator("m-b")
    p = Pokemon(name="Tyranchitar", moves=["Protect"])
    changes = v.repair_pokemon(p)
    assert p.name == "Tyranitar"
    assert any("species -> Tyranitar" in c for c in changes)
    ok, canonical = v.species_legal(p)
    assert ok and canonical == "Tyranitar"


def test_closest_species_canonical_casing_and_safe_misses():
    v = LegalValidator("m-b")
    assert v._closest_species("Alakazamm") == "Alakazam"
    assert v._closest_species("zzz-not-a-species") is None


def test_legal_mega_species_passes():
    v = LegalValidator("m-b")
    ok, name = v.species_legal(_pk("Mega Floette", is_mega=True))
    assert ok and name == "Mega Floette"


# --------------------------------------------------------------- items
def test_fake_item_dropped():
    v = LegalValidator("m-b")
    p = _pk("Tyranitar", item="Summoning Stone", id_="248")
    changes = v.repair_pokemon(p)
    assert any("item" in c for c in changes)
    assert p.item == ""


def test_right_mega_stone_and_mega_flag_set():
    v = LegalValidator("m-b")
    p = _pk("Tyranitar", item="Tyranitarite", id_="248")
    v.repair_pokemon(p)
    assert p.is_mega
    assert p.item == "Tyranitarite"


def test_wrong_mega_stone_dropped():
    v = LegalValidator("m-b")
    p = _pk("Whimsicott", item="Tyranitarite", id_="547")
    changes = v.repair_pokemon(p)
    assert any("item" in c for c in changes)
    assert p.item == ""


def test_existing_item_kept():
    v = LegalValidator("m-b")
    p = _pk("Whimsicott", item="Focus Sash", id_="547")
    v.repair_pokemon(p)
    assert p.item == "Focus Sash"


# --------------------------------------------------------------- moves
def test_fake_move_dropped():
    v = LegalValidator("m-b")
    p = _pk("Charizard", item="Life Orb", id_="006", moves=["Heat Wave", "Summoning Stone"])
    v.repair_pokemon(p)
    assert "Heat Wave" in p.moves
    assert "Summoning Stone" not in p.moves


def test_move_not_learnable_dropped():
    # Charizard cannot learn Purify (legendary signature) in Showdown data
    v = LegalValidator("m-b")
    p = _pk("Charizard", item="Life Orb", id_="006", moves=["Heat Wave", "Purify"])
    v.repair_pokemon(p)
    assert p.moves == ["Heat Wave"] or "Purify" not in p.moves


def test_legal_move_kept():
    v = LegalValidator("m-b")
    p = _pk("Garchomp", item="Life Orb", id_="445", moves=["Earthquake", "Rock Slide"])
    v.repair_pokemon(p)
    assert "Earthquake" in p.moves and "Rock Slide" in p.moves


def test_all_moves_illegal_falls_back_to_protect():
    # regression: the fallback used to re-add the first (illegal) move, which
    # left the team permanently illegal and silently dropped it.
    v = LegalValidator("m-b")
    p = _pk("Tyranitar", item="Assault Vest", id_="248",
            moves=["Will-O-Wisp", "Fissure"])
    v.repair_pokemon(p)
    assert p.moves == ["Protect"]
    assert not [i for i in v.legality_report(_team(p)) if "move" in i]


def test_hyphenated_move_resolved_correctly():
    # regression: "Will-O-Wisp" was rejected because move lookup only stripped
    # spaces, not hyphens, so it never matched the "willowisp" key
    v = LegalValidator("m-b")
    assert v.move_legal(_pk("Mimikyu", id_="778"), "Will-O-Wisp")
    p = _pk("Mimikyu", id_="778", moves=["Will-O-Wisp", "Play Rough", "Protect"])
    v.repair_pokemon(p)
    assert "Will-O-Wisp" in p.moves


def test_pre_evo_move_inheritance():
    # regression: evolved Pokémon inherit their pre-evolutions' egg/level moves,
    # which Showdown's learnset.json does NOT inline. Kingambit should have
    # Sucker Punch (Pawniard's gen-9 egg move) and Conkeldurr Mach Punch (via
    # Timburr).
    v = LegalValidator("m-b")
    king = _pk("Kingambit", id_="983", moves=["Kowtow Cleave", "Sucker Punch", "Protect"])
    assert v.move_legal(king, "Sucker Punch")
    v.repair_pokemon(king)
    assert "Sucker Punch" in king.moves
    conk = _pk("Conkeldurr", id_="534", moves=["Mach Punch", "Drain Punch", "Protect"])
    assert v.move_legal(conk, "Mach Punch")
    v.repair_pokemon(conk)
    assert "Mach Punch" in conk.moves


def test_champion_extra_move_allowed():
    # Light of Ruin is not in Floette's SV learnset but is legal in M-B
    v = LegalValidator("m-b")
    p = _pk("Mega Floette", item="Floettite", moves=["Moonblast", "Light of Ruin"], is_mega=True)
    v.repair_pokemon(p)
    assert "Light of Ruin" in p.moves


# --------------------------------------------------------------- ability
def test_illegal_ability_dropped():
    v = LegalValidator("m-b")
    p = _pk("Charizard", item="Life Orb", id_="006", ab="Wonder Guard")
    changes = v.repair_pokemon(p)
    assert any("ability" in c for c in changes)
    assert p.ability == ""


def test_mega_accepts_base_form_ability():
    # regression: Mega Mawile with the base ability 'Intimidate' is legitimate
    # (base forms can have multiple abilities, megas are conventionally given
    # the base ability even though the mega form itself has a single one)
    v = LegalValidator("m-b")
    p = _pk("Mega Mawile", item="Mawilite", ab="Intimidate", is_mega=True)
    assert v.ability_legal(p)
    # and the mega's own ability is still accepted
    p2 = _pk("Mega Mawile", item="Mawilite", ab="Huge Power", is_mega=True)
    assert v.ability_legal(p2)


# --------------------------------------------------------------- team rules
def test_team_size_and_dupes_flagged():
    v = LegalValidator("m-b")
    t = _team(_pk("Tyranitar", id_="248"), _pk("Tyranitar", id_="248"))
    issues = v.team_issues(t)
    assert any("6" in i for i in issues)
    assert any("duplicate" in i for i in issues)


def test_multiple_megas_allowed():
    # Regulation M-B: only one Mega is ACTIVE per battle, but a team may hold
    # any number of Mega Stones. A two-mega team must NOT be flagged.
    v = LegalValidator("m-b")
    t = _team(
        _pk("Mega Tyranitar", item="Tyranitarite", is_mega=True, id_="248"),
        _pk("Mega Floette", item="Floettite", is_mega=True, id_="670"),
    )
    assert not any("Mega" in i for i in v.team_issues(t))


def test_same_mega_twice_is_duplicate_not_two_megas():
    # regression: 'Gyarados @ Gyaradosite' and 'Mega Gyarados' are the SAME
    # mega; they must be flagged as a duplicate species, never as "2 Megas".
    v = LegalValidator("m-b")
    t = _team(
        _pk("Gyarados", item="Gyaradosite", is_mega=True),
        _pk("Mega Gyarados", item="Gyaradosite", is_mega=True),
    )
    issues = v.team_issues(t)
    assert any("duplicate" in i and "gyarados" in i for i in issues)
    assert not any("Mega Evolutions" in i for i in issues)


def test_forms_are_legal_species():
    v = LegalValidator("m-b")
    for name in ["Rotom-Wash", "Rotom-Heat", "Ninetales-Alola",
                 "Tauros-Paldea-Aqua", "Basculegion ♀", "Basculegion ♂",
                 "Meowstic ♀", "Lycanroc-Midnight"]:
        ok, canon = v.species_legal(_pk(name))
        assert ok, f"{name} should be legal"
        assert canon.lower().startswith(name.lower().split("-")[0].split()[0].lower())


def test_form_moves_legal():
    v = LegalValidator("m-b")
    rotom = _pk("Rotom-Wash", moves=["Hydro Pump", "Volt Switch", "Protect"])
    assert v.move_legal(rotom, "Hydro Pump")
    assert v.move_legal(rotom, "Volt Switch")
    ninetales = _pk("Ninetales-Alola", moves=["Blizzard", "Aurora Veil", "Protect"])
    assert v.move_legal(ninetales, "Blizzard")
    assert v.move_legal(ninetales, "Aurora Veil")


def test_gendered_repair_keeps_gender_id():
    v = LegalValidator("m-b")
    p = Pokemon(name="Basculegion ♀", moves=["Wave Crash", "Hydro Pump", "Protect"])
    v.repair_pokemon(p)
    assert p.id == "902-f"
    assert p.name == "Basculegion ♀"


def test_full_legal_team_clean():
    v = LegalValidator("m-b")
    t = _team(
        _pk("Whimsicott", item="Focus Sash", id_="547"),
        _pk("Garchomp", item="Life Orb", id_="445"),
        _pk("Mega Floette", item="Floettite", is_mega=True, id_="670"),
        _pk("Kingambit", item="Black Glasses", id_="983"),
        _pk("Milotic", item="Sitrus Berry", id_="350"),
        _pk("Tyranitar", item="Assault Vest", id_="248"),
    )
    for p in t.pokemon:
        v.repair_pokemon(p)
    assert v.team_issues(t) == []


def test_weather_abilities_known_and_kept():
    # regression: abilities.json was missing entirely, so every ability was
    # stripped by repair_pokemon, which broke playstyle coverage downstream
    v = LegalValidator("m-b")
    assert "sandstream" in v.store.abilities
    assert "snowwarning" in v.store.abilities
    assert "drizzle" in v.store.abilities
    p = _pk("Tyranitar", id_="248", ab="Sand Stream")
    v.repair_pokemon(p)
    assert p.ability == "Sand Stream"
    d = _pk("Excadrill", id_="530", ab="Sand Rush")
    v.repair_pokemon(d)
    assert d.ability == "Sand Rush"