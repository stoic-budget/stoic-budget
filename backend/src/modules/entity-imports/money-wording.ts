import { normalizeHeader, resolveEnumAlias } from './target-aliases';

/**
 * Cell wordings the plain alias lookup reads the wrong way round, mostly because
 * it settles for a word contained in the cell: "not paid" holds "paid".
 */

// Short words and signs that say which way money went; only as the whole cell.
const DIRECTION_WORDS: Record<string, string> = {
  cr: 'income',
  deposit: 'income',
  inflow: 'income',
  'money in': 'income',
  '+': 'income',
  dr: 'expense',
  withdrawal: 'expense',
  outflow: 'expense',
  'money out': 'expense',
  '-': 'expense',
};

const NOT_FULLY_PAID =
  /\bnot (?:yet |fully )?paid\b|\b(?:partially|partial|partly|part) paid\b|\bto be paid\b|неоплач|не оплач|частично оплач/;

// Checked before the plain lookup: "biweekly" holds "weekly", "semi annual" holds "annual".
const FREQUENCIES: [string, RegExp][] = [
  [
    'biweekly',
    /\bbi ?weekly\b|\bfortnight(?:ly)?\b|\bevery (?:2|two|other) weeks?\b|zweiwöchentlich|(?:раз в|каждые) (?:2|две) недели/,
  ],
  [
    'semiannual',
    /\b(?:semi|bi) ?annual(?:ly)?\b|\bhalf ?yearly\b|\bevery (?:6|six) months\b|\btwice a year\b|halbjährlich|(?:раз в|каждые) полгода/,
  ],
  ['quarterly', /\bevery (?:3|three) months\b/],
  ['annual', /\bevery (?:12|twelve) months\b/],
];

// A period the plans have no value for. Read as monthly or annual it would bill twice or half as
// much, so the importer refuses the row instead.
const NO_SUCH_FREQUENCY =
  /\bbi ?monthly\b|\bsemi ?monthly\b|\bevery other (?:month|year)\b|\btwice (?:a|per) month\b|\bevery (?:(?:2|4|5|7|8|9|10|11|two|four|five) months?|(?:[2-9]|two|three|four|five) years?|(?:[3-9]|three|four|five) weeks?)\b/;

export function isUnsupportedFrequency(raw: string): boolean {
  return NO_SUCH_FREQUENCY.test(normalizeHeader(raw));
}

// "kilogramme" and "килограмма" hold "gramme" and "грамм": the prefix is read first.
const WEIGHT_PREFIXES: [string | null, RegExp][] = [
  ['kg', /^(?:kilo|кило)/],
  [null, /^(?:milli|милли)|^(?:mg|мг)$/],
];

const TAX_ON_A_DIVIDEND =
  /\bdividends? (?:withholding )?(?:tax|wht)$|\bwithholding tax (?:on )?dividends?\b|\btax on dividends?\b|налог на дивиденд|dividendensteuer/;

export function resolveWording(field: string, raw: string): string | null {
  const words = normalizeHeader(raw);
  if (field === 'type') {
    return DIRECTION_WORDS[words || raw.trim()] ?? resolveEnumAlias(field, raw);
  }
  if (field === 'weightUnit') {
    const prefix = WEIGHT_PREFIXES.find(([, pattern]) => pattern.test(words));
    return prefix ? prefix[0] : resolveEnumAlias(field, raw);
  }
  if (field === 'subscriptionFrequency') {
    const found = FREQUENCIES.find(([, pattern]) => pattern.test(words));
    return found ? found[0] : resolveEnumAlias('frequency', raw);
  }
  const resolved = resolveEnumAlias(field, raw);
  if (field === 'status' && resolved === 'paid' && NOT_FULLY_PAID.test(words)) {
    return 'to_pay';
  }
  if (field === 'tradeKind' && resolved === 'dividend' && TAX_ON_A_DIVIDEND.test(words)) {
    return null;
  }
  return resolved;
}
