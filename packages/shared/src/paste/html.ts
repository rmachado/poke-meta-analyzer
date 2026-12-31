import { decodeHTML } from "entities";

const PRE_BLOCK_RE = /<pre\b[^>]*>([\s\S]*?)<\/pre>/gi;
const BR_TAG_RE = /<br\s*\/?>/gi;
const HTML_TAG_RE = /<[^>]+>/g;
const HTML_WRAPPER_RE =
  /<(?:!doctype\b|html\b|head\b|body\b|pre\b|br\s*\/?>)|<([a-z][a-z0-9]*)\b[^>]*>[\s\S]*?<\/\1\s*>/i;
const SP_LINE_RE = /^([ \t]*)SPs\s*:/gim;

/** Decode standard named and numeric HTML5 entities (Worker-, Node-, and browser-safe). */
export function decodeHtmlEntities(input: string): string {
  return decodeHTML(input);
}

/**
 * Strip HTML wrappers (such as pokepast.es pages wrapping each set in `<pre>`),
 * decode HTML entities only for HTML input (never mutating plain Showdown text),
 * and normalize line endings.
 */
export function cleanPokepasteHtml(raw: string): string {
  let text = raw;
  const isHtml = HTML_WRAPPER_RE.test(text);

  if (isHtml) {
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
    text = text.replace(/\u00A0/g, " ");
  }

  text = text.replace(/\uFEFF/g, "");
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
