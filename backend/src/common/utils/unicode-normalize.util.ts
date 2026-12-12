/**
 * Normalize Unicode text for consistent processing
 */
export function normalizeUnicode(text: string): string {
  if (!text) {
    return text;
  }

  // Normalize Unicode (NFC form - canonical decomposition)
  let normalized = text.normalize('NFC');

  // Replace various Unicode whitespace with standard space
  normalized = normalized.replace(/[\u00A0\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]+/g, ' ');

  // Replace Unicode dash variants with standard hyphen
  normalized = normalized.replace(/[\u2010-\u2015\u2212\u2213\uFE58\uFE63\uFF0D]+/g, '-');

  // Replace Unicode quote variants with standard quotes
  normalized = normalized.replace(/[\u2018\u2019\u201B\u2032\u2035\u2039\u203A\u300C\u300D]/g, "'");
  normalized = normalized.replace(/[\u201C-\u201F\u2033\u2036\u2037\u300E\u300F]/g, '"');

  return normalized;
}
