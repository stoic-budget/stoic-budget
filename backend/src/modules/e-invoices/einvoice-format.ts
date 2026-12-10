/** How an e-invoice writes text, amounts, quantities and rates. */
import { decimalFromMinor } from '../../contracts/money/amount';

export const escapeXml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

export const cents = (value: number) => Math.round(value * 100);
/**
 * An amount from its cents. EN 16931 (BR-DEC) allows at most two decimals, so a whole-unit amount
 * (a new yen document, priced in whole yen) is valid as "1100"; `digits` 0 prints that, and an
 * amount that is not a whole number of units still prints both decimals rather than lose a cent.
 */
export const money = (centsValue: number, digits: 0 | 2 = 2) =>
  digits === 0 && centsValue % 100 === 0
    ? String(centsValue / 100)
    : decimalFromMinor(centsValue, 2);
/** Quantities and unit prices keep up to four decimals, without trailing zeros. */
export const decimal = (value: number) => String(Number(value.toFixed(4)));
export const percent = (value: number) => String(Number(value.toFixed(2)));

export function element(name: string, value: string | null | undefined, attributes = ''): string {
  return value === null || value === undefined || value.trim() === ''
    ? ''
    : `<${name}${attributes}>${escapeXml(value.trim())}</${name}>`;
}
