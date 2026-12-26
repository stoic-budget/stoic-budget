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
 * Decodes the character references an OFX (SGML), camt or e-invoice (XML) file
 * writes: the five named ones, `&#NNN;` and `&#xHH;`. One pass, so '&amp;lt;'
 * becomes the text '&lt;' rather than being decoded twice into '<'. A number
 * that is no character XML allows (`&#0;`, past U+10FFFF) stays as written.
 */
export function decodeEntities(value: string): string {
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
