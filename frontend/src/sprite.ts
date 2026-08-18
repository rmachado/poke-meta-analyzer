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
  // Any 'ite' item is a Mega Stone; if the set runs one, show the mega sprite
  // (the parser only marks is_mega for names literally written "Mega X").
  const item = (p.item || "").toLowerCase();
  const isMega = Boolean(p.is_mega) || (item !== "" && item.includes("ite"));
  let suffix = "";
  if (isMega) {
    if (item.endsWith(" x")) suffix = "-mx";
    else if (item.endsWith(" y")) suffix = "-my";
    else suffix = "-m";
  }
  return `https://www.serebii.net/pokemonhome/pokemon/small/${id}${suffix}.png`;
}