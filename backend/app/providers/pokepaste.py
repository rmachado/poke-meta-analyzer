"""Pokepaste / Showdown-export parser.

Parses the standard team-paste text format into structured Pokemon objects.

Example input::

    Arcanine-Hisui @ Focus Sash
    Ability: Rock Head
    Level: 50
    Tera Type: None
    EVs: 252 Atk / 4 SpD / 252 Spe
    Jolly Nature
    - Flare Blitz
    - Head Smash
    - Extreme Speed
    - Protect
"""
from __future__ import annotations

import re
import html as _html
from typing import Optional

from app.models.domain import Pokemon, Team

_MEGA_STONE_RE = re.compile(r"^(.*)(-ite|-ite X|-ite Y)$", re.IGNORECASE)
_EV_RE = re.compile(r"(\d+)\s*([A-Za-z]+)")
_STAT_KEYS = {"hp", "atk", "def", "spa", "spd", "spe"}
_NATURE_RE = re.compile(
    r"^(Adamant|Bashful|Bold|Brave|Calm|Careful|Docile|Gentle|Hardy|Hasty|"
    r"Impish|Jolly|Lax|Lonely|Mild|Modest|Naive|Naughty|Quiet|Quirky|Rash|"
    r"Relaxed|Sassy|Serious|Timid) Nature$"
)


def _parse_stat_line(line: str) -> dict[str, int]:
    result: dict[str, int] = {}
    for m in _EV_RE.finditer(line):
        value = int(m.group(1))
        key = m.group(2).lower()
        if key == "def":
            key = "def"
        if key in _STAT_KEYS or key in ("def", "hp", "atk", "spa", "spd", "spe"):
            result[key] = value
    return result


def _looks_like_mega_name(name: str) -> bool:
    return name.lower().startswith("mega ")


def parse_pokepaste(
    raw: str,
    source_url: str = "",
    resolve_name: Optional[callable] = None,
) -> Team:
    """Parse a pokepaste / Showdown export into a Team.

    ``resolve_name`` is an optional callable ``name -> dict`` (e.g. {"id": ...,
    "types": [...]}) used to attach canonical ids/types. If omitted, the display
    name is used as the id.
    """
    blocks = _split_into_blocks(_clean_text(raw))
    team = Team(source_url=source_url)
    for block in blocks:
        pokemon = _parse_block(block, resolve_name=resolve_name)
        team.pokemon.append(pokemon)
    return team


def _clean_text(raw: str) -> str:
    """Strip HTML (pokepast.es wraps each Pokémon in a <pre> block)."""
    if "<pre" in raw.lower():
        parts = re.findall(r"<pre[^>]*>(.*?)</pre>", raw, re.S)
        if parts:
            raw = "\n\n".join(parts)
    # strip remaining tags and unescape entities
    raw = re.sub(r"<[^>]+>", "", raw)
    return _html.unescape(raw)


def _split_into_blocks(raw: str) -> list[str]:
    """Split paste text into per-Pokémon blocks.

    A new block starts at a line like 'Name @ Item' (or bare 'Name') that is
    not a move/EV line. The safest heuristic: split on lines ending in
    ' @ <item>', plus handle the trailing title lines some pastes add.
    """
    lines = raw.splitlines()
    blocks: list[str] = []
    current: list[str] = []
    header_pattern = re.compile(r"^[^:\-].* @ .+$")
    for line in lines:
        stripped = line.rstrip()
        if not stripped:
            continue
        if header_pattern.match(stripped) and current:
            blocks.append("\n".join(current))
            current = []
        current.append(stripped)
    if current:
        # drop trailing non-pokemon junk (e.g. "<name>'s team" title lines)
        blocks.append("\n".join(current))
    # Filter blocks that clearly aren't Pokémon (missing moves or ability).
    cleaned = []
    for b in blocks:
        if _parse_block(b, silent=True).moves:
            cleaned.append(b)
    return cleaned


def _parse_block(block: str, resolve_name: Optional[callable] = None, silent: bool = False) -> Pokemon:
    lines = [ln for ln in block.splitlines() if ln.strip()]
    p = Pokemon()

    header = lines[0] if lines else ""
    item = ""
    name_part = header
    if "@" in header:
        name_part, _, item = header.partition("@")
        item = item.strip()

    display = " ".join(name_part.split())

    is_mega = _looks_like_mega_name(display)
    base_name = display[5:].strip() if is_mega else display

    p.item = item
    p.is_mega = is_mega
    p.name = display

    if resolve_name is not None:
        try:
            info = resolve_name(base_name) or {}
            if info:
                p.id = info.get("id", base_name)
                if not p.types:
                    p.types = list(info.get("types", []))
                if not p.name or is_mega:
                    p.name = info.get("name", display)
        except Exception:
            p.id = base_name
    else:
        p.id = base_name

    for line in lines[1:]:
        if line.startswith("Ability:"):
            p.ability = line.split(":", 1)[1].strip()
        elif line.startswith("Level:"):
            try:
                p.level = int(line.split(":", 1)[1].strip())
            except ValueError:
                pass
        elif line.startswith("Tera Type:"):
            pass  # champions has no tera; ignore
        elif line.startswith("EVs:"):
            p.evs = _parse_stat_line(line)
        elif line.startswith("IVs:"):
            p.ivs = _parse_stat_line(line)
        elif _NATURE_RE.match(line.strip()):
            p.nature = line.strip().split()[0]
        elif line.startswith("Shiny:") or line.startswith("Happiness:") or line.startswith("Gigantamax:"):
            continue
        elif line.startswith("-") or line.startswith("~"):
            move = line.lstrip("-~ ").strip()
            if move and move not in p.moves:
                p.moves.append(move)

    # Strip 'Mega ' for canonical id mapping of the base form.
    if is_mega and not p.id:
        p.id = base_name
    return p
