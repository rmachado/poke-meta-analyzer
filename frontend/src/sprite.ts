// Build Serebii small-sprite URLs from the same id convention LabMaus uses
// (e.g. "670" Floette, "059-h" Arcanine-Hisui, "670-m" Mega Floette).
export interface SpriteInfo {
  id?: string;
  is_mega?: boolean;
  item?: string;
}

export function spriteUrl(p: SpriteInfo): string | undefined {
  const id = p.id;
  if (!id || !/^[0-9a-z-]+$/.test(id)) return undefined;
  // Mega Stones are the only items ending in "-ite" (optionally with an " X"/" Y"
  // form suffix, e.g. "Charizardite Y"). The parser only marks is_mega for names
  // literally written "Mega X", so also infer it from the held item.
  const item = (p.item || "").trim().toLowerCase();
  const isMega = Boolean(p.is_mega) || /ite(?: [xy])?$/.test(item);
  let suffix = "";
  if (isMega) {
    if (/ y$/.test(item)) suffix = "-my";
    else if (/ x$/.test(item)) suffix = "-mx";
    else suffix = "-m";
  }
  return `https://www.serebii.net/pokemonhome/pokemon/small/${id}${suffix}.png`;
}