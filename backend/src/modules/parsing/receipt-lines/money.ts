// Money figures inside a piece of text. Cents, signed; where each one starts and ends.
export type Money = { cents: number; negative: boolean; from: number; to: number; xEnd: number };

// 12,50  1.234,56  -0,66  0,66-  5,99B  =7.00  ¥98   not: dates, 1,000 (quantity), 23,00%
const DECIMAL =
  /(?<![\d.,])([-−–]\s?)?(\d{1,3}(?:[ .,'’]\d{3})+|\d+)\s?[.,]\s{0,2}(\d{2})(?![.,]?\d)(?!\s?(?:%|(?:g|kg|ml)(?!\p{L})))(\s?[-−](?![\p{L}\d])(?!\s\d))?/gu;
// A reduction printed with one decimal: "-4.9". Only with its minus, or a weight would pass.
const ONE_DECIMAL =
  /(?<![\d.,\p{L}])([-−–]\s?)(\d{1,5})[.,](\d)()(?![.,]?\d)(?!\s?(?:%|kg|g|l|ml)(?!\p{L}))/gu;
// Three decimals ending in zero, as the last figure of a row: "9.950" is 9.95.
const THREE_DECIMAL = /(?<![\d.,])([-−–]\s?)?(\d{1,4})[.,](\d{2})0()(?=\s*(?:[A-Z€$£]{0,3})\s*$)/gu;
// Registers that price to a hundredth of a cent: "0.9999" as the last figure of a row is 1.00.
const FOUR_DECIMAL = /(?<![\d.,])([-−–]\s?)?(\d{0,4})[.,](\d{4})()(?=\s*(?:[A-Z€$£]{0,3})\s*$)/gu;
// Currencies printed without cents: 91.000  17,500  6 009  ¥98. A run of six digits is a code.
const WHOLE =
  /(?<![\d.,:/-])([-−–]\s?)?(\d{1,3}(?:[.,]\d{3})+|\d{1,5})()(?![.,:/]?\d)(?!-\d)(?!\s?%)(\s?[-−](?![\p{L}\d])(?!\s\d))?/gu;
// "$20" among figures with cents is money all the same.
const SIGNED_WHOLE = /(?<=[$€£₪₽]\s?)()(\d{1,6})()(?![.,]?\d)(?!\s?%)()/gu;
// A dash with a space on both sides separates ("Add-on - 5.00"), unless the row takes money off.
const OFF =
  /rabat|rabatt|discount|coupon|voucher|korting|pfand|leergut|скидк|знижк|opust|remise|sconto/iu;
// "4870200143021 - 560.00": the dash separates a product code from its price.
const CODE_BEFORE = /\d{8,}\s+$/;

export function money(text: string, whole: boolean): Omit<Money, 'xEnd'>[] {
  const found: Omit<Money, 'xEnd'>[] = [];
  for (const rx of whole
    ? [WHOLE]
    : [DECIMAL, ONE_DECIMAL, THREE_DECIMAL, FOUR_DECIMAL, SIGNED_WHOLE]) {
    for (const m of text.matchAll(rx)) {
      const from = m.index;
      const to = from + m[0].length;
      if (found.some(f => f.from < to && from < f.to)) {
        continue;
      }
      const fraction = (m[3] || '0').padEnd(2, '0');
      const cents = Math.round(
        Number(m[2].replace(/\D/g, '')) * 100 + Number(fraction) / 10 ** (fraction.length - 2),
      );
      const before = text.slice(0, from);
      const spaced = m[1] !== undefined && /\s$/.test(m[1]);
      const separator =
        spaced && (CODE_BEFORE.test(before) || (/\p{L}\s+$/u.test(before) && !OFF.test(before)));
      found.push({ cents, negative: Boolean((m[1] && !separator) || m[4]), from, to });
    }
  }
  return found.sort((a, b) => a.from - b.from);
}
