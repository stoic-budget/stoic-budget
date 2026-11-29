/**
 * Turns a chat line like "coffee 4.50", "4,50 € кофе" or "lunch 12.30 EUR"
 * into an expense. One number is the amount; a currency may sit next to it;
 * everything else is the merchant. With several numbers ("ACME Phone 15 case
 * 20") the one next to a currency wins, else the last one.
 */
export interface ParsedExpenseText {
  amount: number;
  currency: string | null;
  merchant: string;
}

const CURRENCY_ALIASES: Record<string, string> = {
  '€': 'EUR',
  eur: 'EUR',
  евро: 'EUR',
  $: 'USD',
  usd: 'USD',
  '£': 'GBP',
  gbp: 'GBP',
  '₸': 'KZT',
  kzt: 'KZT',
  тг: 'KZT',
  тенге: 'KZT',
  '₽': 'RUB',
  rub: 'RUB',
  руб: 'RUB',
  '₴': 'UAH',
  uah: 'UAH',
  грн: 'UAH',
  pln: 'PLN',
  zł: 'PLN',
  chf: 'CHF',
  czk: 'CZK',
  sek: 'SEK',
  try: 'TRY',
  '₺': 'TRY',
};

// "1 500" / "1\u00a0299,99": thousands grouped by a space, NBSP or narrow NBSP.
const AMOUNT_PATTERN =
  /(?<![\d.,])((?:\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d{1,9})(?:[.,]\d{1,2})?)(?![\d.,])/gu;
const GROUP_SPACE_PATTERN = /[ \u00a0\u202f]/gu;
const CURRENCY_PATTERN = /^(€|\$|£|₸|₽|₴|₺|[a-zа-яё]{2,5})$/iu;
const SEPARATOR_PATTERN = /[\s\-–—:,;]/u;

// A loop rather than /[…]+$/: an anchored run of separators backtracks
// quadratically on long user text.
function trimSeparators(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && SEPARATOR_PATTERN.test(value[start])) {
    start++;
  }
  while (end > start && SEPARATOR_PATTERN.test(value[end - 1])) {
    end--;
  }
  return value.slice(start, end);
}

interface AmountCandidate {
  amount: number;
  currency: string | null;
  merchantParts: string[];
}

const takeCurrency = (token: string | undefined): string | null => {
  if (!token) return null;
  const normalised = token.toLowerCase();
  return CURRENCY_PATTERN.test(token) && CURRENCY_ALIASES[normalised]
    ? CURRENCY_ALIASES[normalised]
    : null;
};

function readCandidate(text: string, match: RegExpMatchArray): AmountCandidate {
  const index = match.index ?? 0;
  const amount = Number(match[1].replace(GROUP_SPACE_PATTERN, '').replace(',', '.'));
  const before = text.slice(0, index).trim();
  const after = text.slice(index + match[0].length).trim();

  // A currency glued to the amount ("4.50€", "450тг") or the next/previous token.
  const afterTokens = after.split(/\s+/).filter(Boolean);
  const beforeTokens = before.split(/\s+/).filter(Boolean);
  const afterCurrency = takeCurrency(afterTokens[0]);
  if (afterCurrency) {
    return {
      amount,
      currency: afterCurrency,
      merchantParts: [before, afterTokens.slice(1).join(' ')],
    };
  }
  const beforeCurrency = takeCurrency(beforeTokens[beforeTokens.length - 1]);
  if (beforeCurrency) {
    return {
      amount,
      currency: beforeCurrency,
      merchantParts: [beforeTokens.slice(0, -1).join(' '), after],
    };
  }
  return { amount, currency: null, merchantParts: [before, after] };
}

export function parseExpenseText(input: string): ParsedExpenseText | null {
  const text = input.trim();
  if (!text || text.startsWith('/')) return null;

  const candidates = [...text.matchAll(AMOUNT_PATTERN)].map(match => readCandidate(text, match));
  const chosen = candidates.filter(c => c.currency).pop() ?? candidates.pop();
  if (!(chosen && chosen.amount > 0)) return null;

  const merchant = trimSeparators(chosen.merchantParts.join(' ')).replace(/\s+/g, ' ');

  return { amount: Math.round(chosen.amount * 100) / 100, currency: chosen.currency, merchant };
}
