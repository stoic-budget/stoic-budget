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
  ['biweekly', /\bbi ?weekly\b|\bfortnight(?:ly)?\b|\bevery (?:2|two) weeks\b|zweiwöchentlich/],
  [
    'semiannual',
    /\bsemi ?annual(?:ly)?\b|\bbiannual(?:ly)?\b|\bhalf ?yearly\b|\bevery (?:6|six) months\b|halbjährlich|раз в полгода/,
  ],
];

const TAX_ON_A_DIVIDEND =
  /\bdividends? (?:withholding )?(?:tax|wht)$|\bwithholding tax (?:on )?dividends?\b|\btax on dividends?\b|налог на дивиденд|dividendensteuer/;

export function resolveWording(field: string, raw: string): string | null {
  const words = normalizeHeader(raw);
  if (field === 'type') {
    return DIRECTION_WORDS[words || raw.trim()] ?? resolveEnumAlias(field, raw);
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
