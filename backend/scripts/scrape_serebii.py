"""Scrape Pokémon Champions species pages from Serebii to build
champions_overrides.json (stats/types/abilities for Champions-specific forms,
especially the new megas not present in Showdown data).

Usage:
    python -m scripts.scrape_serebii [slug ...]   # default: meta species list

Writes backend/app/data/refs/champions_overrides.json.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import httpx

REFS_DIR = Path(__file__).resolve().parents[1] / "app" / "data" / "refs"

BASE_URL = "https://www.serebii.net/pokedex-champions/{slug}/"

# species whose Champions pages we need (new megas + anything unusual)
DEFAULT_SLUGS = [
    "floette", "staraptor", "froslass", "scovillain", "excadrill", "glimmora",
    "delphox", "dragonite", "raichu", "skarmory", "clefable", "meganium",
    "feraligatr", "ampharos", "victreebel", "starmie", "mawile", "swampert",
    "gengar", "charizard", "tyranitar", "garchomp", "blastoise", "venusaur",
    "aerodactyl", "gyarados", "absol", "banette", "camerupt", "altaria",
    "gardevoir", "sceptile", "blaziken", "metagross", "lucario", "heracross",
    "scizor", "steelix", "houndoom", "kangaskhan", "pinsir", "pidgeot",
    "beedrill", "aggron", "glalie", "medicham", "manectric", "sharpedo",
    "lopunny", "slowbro", "gallade", "mega-starmie", "arbok", "toxicroak",
    "sneasler", "scovillain", "basculegion", "lycanroc", "ditto",
]

# Showdown keys for standard megas we already trust; scraper will fill the rest
KNOWN_STANDARD_MEGAS = {
    "Venusaur", "Charizard X", "Charizard Y", "Blastoise", "Beedrill",
    "Pidgeot", "Alakazam", "Mawile", "Gengar", "Kangaskhan", "Pinsir",
    "Gyarados", "Aerodactyl", "Slowbro", "Steelix", "Scizor", "Heracross",
    "Houndoom", "Tyranitar", "Sceptile", "Blaziken", "Swampert", "Gardevoir",
    "Sableye", "Aggron", "Medicham", "Manectric", "Sharpedo", "Camerupt",
    "Altaria", "Banette", "Absol", "Glalie", "Metagross", "Lopunny",
    "Garchomp", "Lucario", "Abomasnow", "Gallade", "Audino",
}


def clean(txt: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", txt))


def _form_name_from_header(seg: str) -> str | None:
    # "> Type <Name>  Japan : ..."
    m = re.search(r">\s*Type\s+([A-Za-z][A-Za-z\-' ]{0,40}?)\s+(?:Japan|National)", seg)
    if m:
        return m.group(1).strip()
    return None


def parse_page(html: str) -> list[dict]:
    """Extract per-form {name, types, abilities, stats} from a species page.

    Each form is a section starting at a ``>Type</td>`` table header. We split
    the page on those headers and parse each section independently.
    """
    headers = list(re.finditer(r">\s*Type</td>", html))
    sections = []
    for idx, m in enumerate(headers):
        start = m.end()
        end = headers[idx + 1].start() if idx + 1 < len(headers) else len(html)
        sections.append(html[start:end])

    forms = []
    for seg in sections:
        # form name: first fooinfo cell after the Type header (may wrap an <a>)
        nm = re.search(
            r'<td class="fooinfo">\s*(?:<a [^>]*>)?\s*([^<>]{1,40}?)\s*</a>\s*</td>'
            r'|<td class="fooinfo">\s*([^<>]{1,40}?)\s*</td>',
            seg,
        )
        name = (nm.group(1) or nm.group(2)).strip() if nm else None
        if not name:
            continue
        # types appear between the name cell and the Abilities row
        ab_pos = seg.find("Abilities</b>")
        if ab_pos == -1:
            ab_pos = len(seg)
        type_span = seg[:ab_pos]
        types = list(dict.fromkeys(re.findall(r"/pokedex-bw/type/([a-z]+)\.gif", type_span)[:4]))
        ab_seg = re.search(r"Abilities</b>:(.*?)</td>", seg, re.S)
        abilities = []
        if ab_seg:
            abilities = [
                a.strip()
                for a in re.findall(r"<b>([A-Za-z \-]+)</b>", ab_seg.group(1))
                if a.strip()
            ]
        stats = None
        sm = re.search(r"Base Stats\s*-\s*Total:\s*\d+</td>\s*(.*?)\s*</tr>", seg, re.S)
        if sm:
            values = re.findall(r"(\d+)</td>", sm.group(1))[:6]
            if len(values) >= 6:
                stats = [int(v) for v in values]
        forms.append({
            "name": name,
            "types": types,
            "abilities": abilities,
            "stats": stats,
        })
    return forms


async def fetch_slug(client: httpx.AsyncClient, slug: str) -> list[dict]:
    url = BASE_URL.format(slug=slug)
    r = await client.get(url, headers={"User-Agent": "Mozilla/5.0"})
    r.raise_for_status()
    return parse_page(r.text)


async def main(slugs: list[str]) -> None:
    # species id lookup: LabMaus name -> id (e.g. "Arcanine-Hisui" -> "059-h")
    name_to_id: dict[str, str] = {}
    pokemon_path = REFS_DIR / "pokemon.json"
    if pokemon_path.exists():
        for entry in json.loads(pokemon_path.read_text(encoding="utf-8")):
            name_to_id[entry["name"].lower()] = entry["id"]

    async with httpx.AsyncClient(follow_redirects=True, verify=False) as client:
        overrides: dict[str, dict] = {}
        species_overrides: dict[str, dict] = {}
        for slug in slugs:
            try:
                forms = await fetch_slug(client, slug)
            except Exception as e:
                print(f"  !! {slug}: {e}")
                continue
            for form in forms:
                name = form["name"]
                stats = form["stats"]
                if not stats or len(stats) < 6:
                    continue
                is_mega = name.lower().startswith("mega")
                data = {
                    "name": name,
                    "types": form["types"],
                    "stats": {
                        "hp": stats[0], "atk": stats[1], "def": stats[2],
                        "spa": stats[3], "spd": stats[4], "spe": stats[5],
                    },
                    "abilities": form["abilities"],
                }
                if is_mega:
                    stone = _mega_stone_for(slug, name)
                    if not stone:
                        print(f"  !! {slug}/{name}: no mega stone mapping, skipped")
                        continue
                    overrides[stone] = data
                    print(f"  mega {stone:>16}: {name.strip():20} {form['types']} {stats}")
                else:
                    # base forms: Showdown already has correct types; only
                    # override stats (Champions may rebalance them)
                    base_id = name_to_id.get(name.lower(), slug)
                    base_data = {
                        "name": name,
                        "stats": data["stats"],
                        "abilities": form["abilities"],
                    }
                    species_overrides[base_id] = base_data
                    print(f"  base {base_id:>16}: {name:20} {stats}")

    out = {
        "version": "serebii-champions",
        "pokemon": overrides,
        "species": species_overrides,
    }
    dest = REFS_DIR / "champions_overrides.json"
    dest.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\nwrote {len(overrides)} mega + {len(species_overrides)} base overrides to {dest}")


def _mega_stone_for(slug: str, form_name: str) -> str | None:
    # map form name -> canonical mega stone for the species slug
    slug_caps = slug.replace("-", " ").title().replace(" ", "")
    lookup = {
        "floette": "Floettite", "staraptor": "Staraptite", "froslass": "Froslassite",
        "scovillain": "Scovillainite", "excadrill": "Excadrillite", "glimmora": "Glimmoraite",
        "delphox": "Delphoxite", "dragonite": "Dragoniteite", "raichu": "Raichunite",
        "skarmory": "Skarmorite", "clefable": "Clefablite", "meganium": "Meganiumite",
        "feraligatr": "Feraligatrite", "ampharos": "Ampharosite", "victreebel": "Victreebelite",
        "starmie": "Starmite", "mawile": "Mawilite", "swampert": "Swampertite",
        "gengar": "Gengarite", "charizard": "Charizardite", "tyranitar": "Tyranitarite",
        "garchomp": "Garchompite", "blastoise": "Blastoisinite", "venusaur": "Venusaurite",
        "aerodactyl": "Aerodactylite", "gyarados": "Gyaradosite", "absol": "Absolite",
        "banette": "Banettite", "camerupt": "Cameruptite", "altaria": "Altarianite",
        "gardevoir": "Gardevoirite", "sceptile": "Sceptilite", "blaziken": "Blazikenite",
        "metagross": "Metagrossite", "lucario": "Lucarionite", "heracross": "Heracronite",
        "scizor": "Scizorite", "steelix": "Steelixite", "houndoom": "Houndoominite",
        "kangaskhan": "Kangaskhanite", "pinsir": "Pinsirite", "pidgeot": "Pidgeotite",
        "beedrill": "Beedrillite", "aggron": "Aggronite", "glalie": "Glalitite",
        "medicham": "Medichamite", "manectric": "Manectite", "sharpedo": "Sharpedonite",
        "lopunny": "Lopunnite", "slowbro": "Slowbronite", "gallade": "Galladite",
    }
    base = lookup.get(slug)
    if base == "Charizardite" and "X" in form_name:
        return "Charizardite X"
    if base == "Charizardite" and "Y" in form_name:
        return "Charizardite Y"
    if base == "Raichunite" and "X" in form_name:
        return "Raichunite X"
    if base == "Raichunite" and "Y" in form_name:
        return "Raichunite Y"
    return base


if __name__ == "__main__":
    args = sys.argv[1:]
    import asyncio

    asyncio.run(main(args or DEFAULT_SLUGS))
