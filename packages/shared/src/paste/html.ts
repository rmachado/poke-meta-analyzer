const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  female: "♀",
  male: "♂",
};

const ENTITY_RE = /&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi;
const PRE_BLOCK_RE = /<pre\b[^>]*>([\s\S]*?)<\/pre>/gi;
const BR_TAG_RE = /<br\s*\/?>/gi;
const HTML_TAG_RE = /<[^>]+>/g;
const SP_LINE_RE = /^([ \t]*)SPs\s*:/gim;

/** Decode standard named and numeric HTML entities in a single pass. */
export function decodeHtmlEntities(input: string): string {
  return input.replace(ENTITY_RE, (match, dec?: string, hex?: string, named?: string) => {
    if (dec !== undefined) {
      const codePoint = Number.parseInt(dec, 10);
      if (Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff) {
        return String.fromCodePoint(codePoint);
      }
      return match;
    }
    if (hex !== undefined) {
      const codePoint = Number.parseInt(hex, 16);
      if (Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff) {
        return String.fromCodePoint(codePoint);
      }
      return match;
    }
    if (named !== undefined) {
      return NAMED_ENTITIES[named.toLowerCase()] ?? match;
    }
    return match;
  });
}

/**
 * Strip HTML wrappers (such as pokepast.es pages wrapping each set in `<pre>`),
 * decode HTML entities, and normalize line endings / non-breaking spaces.
 */
export function cleanPokepasteHtml(raw: string): string {
  let text = raw;

  // Prefer extracted <pre> contents when an HTML paste page is supplied.
  if (/<pre\b/i.test(text)) {
    const parts: string[] = [];
    PRE_BLOCK_RE.lastIndex = 0;
    for (let match = PRE_BLOCK_RE.exec(text); match !== null; match = PRE_BLOCK_RE.exec(text)) {
      if (match[1] !== undefined) {
        parts.push(match[1]);
      }
    }
    if (parts.length > 0) {
      text = parts.join("\n\n");
    }
  }

  text = text.replace(BR_TAG_RE, "\n").replace(HTML_TAG_RE, "");
  text = decodeHtmlEntities(text);
  text = text.replace(/\uFEFF/g, "").replace(/\u00A0/g, " ");
  text = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  return text.trim();
}

/**
 * Normalize Showdown/Champions `SPs:` lines to `EVs:` so `@pkmn/sets` parses
 * the stat values instead of silently dropping the line.
 */
export function normalizeStatLinesForImport(text: string): string {
  return text.replace(SP_LINE_RE, "$1EVs:");
}
