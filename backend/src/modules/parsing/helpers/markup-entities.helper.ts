const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

/** A code point XML allows as a character (tab, line breaks, and the rest past the controls). */
const isXmlChar = (code: number) =>
  code === 0x9 ||
  code === 0xa ||
  code === 0xd ||
  (code >= 0x20 && code <= 0xd7ff) ||
  (code >= 0xe000 && code <= 0xfffd) ||
  (code >= 0x10000 && code <= 0x10ffff);

/**
 * Decodes the character references an OFX (SGML) or camt (XML) file writes.
 * One pass, so '&amp;lt;' becomes the text '&lt;' rather than being decoded
 * twice into '<'. Kept as it was: a payee is part of a row's fingerprint, so
 * a re-import must read it the same way as the first import did.
 */
export function decodeEntities(value: string): string {
  return value.replace(/&(?:#(\d+)|(amp|lt|gt|quot|apos));/g, (_, code, name) =>
    code ? String.fromCharCode(Number(code)) : NAMED_ENTITIES[name],
  );
}

/**
 * The text of an XML element as written (an e-invoice): the five named
 * references, `&#NNN;` and `&#xHH;`, in one pass. A number that is no
 * character XML allows (`&#0;`, a lone surrogate, past U+10FFFF) stays as
 * written. Entities a file defines itself are never expanded.
 */
export function decodeXmlText(value: string): string {
  return value.replace(
    /&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|(amp|lt|gt|quot|apos));/g,
    (written, decimal, hex, name) => {
      if (name) {
        return NAMED_ENTITIES[name];
      }
      const code = decimal ? Number(decimal) : Number.parseInt(hex, 16);
      return isXmlChar(code) ? String.fromCodePoint(code) : written;
    },
  );
}
