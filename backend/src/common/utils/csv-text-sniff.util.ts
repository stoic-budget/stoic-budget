import { sniffStatementFormat } from '../../modules/parsing/parsers/statement-formats.util';

// Any control character but tab, line feed and carriage return: text never has one.
// biome-ignore lint/suspicious/noControlCharactersInRegex: that is what this looks for
const BINARY_CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/;

/**
 * Whether decoded first bytes can be a CSV. A file named .csv under a browser's
 * guess (text/plain, octet-stream, …) has no type to rely on, so the text itself
 * must look like a table: no binary bytes (ELF, JPEG, …), no markup (HTML, XML),
 * and not another statement format (OFX, QIF, camt, MT940) with the wrong name.
 */
export function looksLikeCsvText(sample: string): boolean {
  if (BINARY_CONTROL.test(sample)) return false;
  if (/^\s*</.test(sample)) return false;
  return sniffStatementFormat(sample) === null;
}
