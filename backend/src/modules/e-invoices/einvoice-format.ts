/** How an e-invoice writes text, amounts, quantities and rates. */

export const escapeXml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

export const cents = (value: number) => Math.round(value * 100);
export const money = (centsValue: number) => (centsValue / 100).toFixed(2);
/** Quantities and unit prices keep up to four decimals, without trailing zeros. */
export const decimal = (value: number) => String(Number(value.toFixed(4)));
export const percent = (value: number) => String(Number(value.toFixed(2)));
