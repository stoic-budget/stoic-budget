import { describe, expect, it } from 'vitest';
import { maxAmountFor } from '@/app/lib/contracts/money/minor';
import { formatMoney, moneySign } from '../format-money';

import {
  ALWAYS_ALLOW_STATEMENT_DUPLICATES,
  STATEMENTS_OPEN_EXPENSE_DRAWER_EVENT,
  WORLD_CURRENCY_CODES,
  buildCurrencySearchIndex,
  computeManualAmountFontSize,
  entryAmountLabel,
  hasPositiveManualAmount,
  isManualAmountTooLarge,
  resolveExpenseDrawerMode,
  sanitizeManualAmountInput,
  typedAmountLabel,
  validateManualExpenseDraft,
} from '../statement-expense-drawer';

describe('statement expense drawer helpers', () => {
  it('always allows duplicate statements for uploads', () => {
    expect(ALWAYS_ALLOW_STATEMENT_DUPLICATES).toBe(true);
  });

  it('uses stable event name for opening drawer', () => {
    expect(STATEMENTS_OPEN_EXPENSE_DRAWER_EVENT).toBe('statements:open-expense-drawer');
  });

  it('resolves unsupported mode to scan by default', () => {
    expect(resolveExpenseDrawerMode('foo')).toBe('scan');
    expect(resolveExpenseDrawerMode('manual')).toBe('manual');
  });

  it('validates manual form required fields', () => {
    expect(
      validateManualExpenseDraft({
        amount: '',
        currency: 'KZT',
        description: '',
        merchant: '',
        categoryId: '',
        taxRateId: '',
      }),
    ).toEqual({ amount: false, merchant: false, category: false });

    expect(
      validateManualExpenseDraft({
        amount: '123.50',
        currency: 'KZT',
        description: '',
        merchant: 'Coffee place',
        categoryId: 'category-1',
        taxRateId: '',
      }),
    ).toEqual({ amount: true, merchant: true, category: true });
  });

  it('keeps the marks as typed, so the amount is read once', () => {
    expect(sanitizeManualAmountInput('12ab3')).toBe('123');
    // "1,234.50" used to be rewritten key by key into 1.23450.
    expect(sanitizeManualAmountInput('1,234.50')).toBe('1,234.50');
    expect(sanitizeManualAmountInput('00,11')).toBe('00,11');
  });

  it('detects whether manual amount is a positive number', () => {
    expect(hasPositiveManualAmount('0')).toBe(false);
    expect(hasPositiveManualAmount('0.01')).toBe(true);
    expect(hasPositiveManualAmount('foo')).toBe(false);
    expect(hasPositiveManualAmount('12.3.4')).toBe(false);
    expect(hasPositiveManualAmount('1,234', 'EUR')).toBe(false);
    expect(hasPositiveManualAmount('1,234', 'KWD')).toBe(false);
    expect(hasPositiveManualAmount('1.234', 'KWD')).toBe(true);
    expect(hasPositiveManualAmount('0,125', 'KWD')).toBe(true);
  });

  it('takes an amount up to the most the server takes and calls one past it too large (#1725)', () => {
    // Each currency's own limit: 9 trillion in hundredths, 999,999,999,999.999 KWD.
    for (const currency of ['EUR', 'JPY', 'KWD', 'CLF']) {
      const atLimit = String(maxAmountFor(currency));
      const over = String(Math.floor(maxAmountFor(currency)) + 1);
      expect(hasPositiveManualAmount(atLimit, currency)).toBe(true);
      expect(isManualAmountTooLarge(atLimit, currency)).toBe(false);
      expect(hasPositiveManualAmount(over, currency)).toBe(false);
      expect(isManualAmountTooLarge(over, currency)).toBe(true);
    }
    expect(isManualAmountTooLarge('1000000000000', 'KWD')).toBe(true);
    expect(isManualAmountTooLarge('300000000000', 'CLF')).toBe(true);
    expect(isManualAmountTooLarge('300000000000', 'EUR')).toBe(false);
    expect(isManualAmountTooLarge('99999999999999999', 'JPY')).toBe(true);
    expect(isManualAmountTooLarge('foo', 'EUR')).toBe(false);
  });

  it('includes world currency list with common currencies', () => {
    expect(WORLD_CURRENCY_CODES).toContain('USD');
    expect(WORLD_CURRENCY_CODES).toContain('EUR');
    expect(WORLD_CURRENCY_CODES).toContain('KZT');
  });

  // The metals have ISO 4217 codes and the rate tables quote them, but a troy
  // ounce is not money: picking XAU as an account currency would be nonsense.
  it('leaves the precious metals out of the currency picker', () => {
    for (const metal of ['XAU', 'XAG', 'XPT', 'XPD']) {
      expect(WORLD_CURRENCY_CODES).not.toContain(metal);
    }
  });

  it('builds searchable currency labels and filters by query', () => {
    const items = buildCurrencySearchIndex(['USD', 'KZT']);
    expect(items.some(item => item.code === 'USD')).toBe(true);
    expect(items.some(item => item.label.toLowerCase().includes('kzt'))).toBe(true);
  });

  it('reduces manual amount font size as value grows', () => {
    const shortValueSize = computeManualAmountFontSize('1');
    const mediumValueSize = computeManualAmountFontSize('123456');
    const longValueSize = computeManualAmountFontSize('123456789012');

    expect(shortValueSize).toBeGreaterThan(mediumValueSize);
    expect(mediumValueSize).toBeGreaterThan(longValueSize);
    expect(longValueSize).toBeGreaterThanOrEqual(24);
  });

  it('leaves room for a three-letter sign next to a short amount (#1744)', () => {
    // The largest sizes at which the figure and the sign fit the 290px row, measured in Chromium.
    expect(computeManualAmountFontSize('1500', 'USD')).toBeLessThanOrEqual(63);
    expect(computeManualAmountFontSize('500', 'EUR')).toBeLessThanOrEqual(71);
    expect(computeManualAmountFontSize('0000', 'MWK')).toBeLessThanOrEqual(54);
    // A one-character sign keeps the size it had.
    expect(computeManualAmountFontSize('1500', '€')).toBe(computeManualAmountFontSize('1500'));
  });
});

// Intl's spaces: a no-break one before "€" in German and French, a narrow one grouping French thousands.
const NBSP = '\u00a0';
const NNBSP = '\u202f';

describe('manual amount labels (#1744)', () => {
  const typedInGerman = '1.234,56';
  const typedWithDot = '1234.56';

  it('shows a typed amount the way the locale writes money', () => {
    expect(typedAmountLabel(typedWithDot, 'EUR', 'en')).toBe('€1,234.56');
    expect(typedAmountLabel(typedInGerman, 'EUR', 'de')).toBe(`1.234,56${NBSP}€`);
    expect(typedAmountLabel(typedWithDot, 'EUR', 'de')).toBe(`1.234,56${NBSP}€`);
    expect(typedAmountLabel(typedWithDot, 'EUR', 'fr')).toBe(`1${NNBSP}234,56${NBSP}€`);
  });

  it('shows nothing typed as zero, and a figure finer than cents with all its digits', () => {
    expect(typedAmountLabel('', 'EUR', 'de')).toBe(`0,00${NBSP}€`);
    expect(typedAmountLabel('12.3456', 'EUR', 'de')).toBe(`12,3456${NBSP}€`);
  });

  it('labels a stored amount the same way', () => {
    expect(entryAmountLabel(60, 'EUR', 'en')).toBe('€60.00');
    expect(entryAmountLabel(60, 'EUR', 'de')).toBe(`60,00${NBSP}€`);
    // A stored row finer than cents (a chip's source) keeps all three digits.
    expect(entryAmountLabel(12.345, 'EUR', 'de')).toBe(`12,345${NBSP}€`);
  });

  it('shows at most the four decimals an amount is stored with, rounded the same way', () => {
    expect(typedAmountLabel('12.345678', 'EUR', 'en')).toBe('€12.3457');
    expect(typedAmountLabel('0.00005', 'EUR', 'en')).toBe('€0.0001');
    expect(entryAmountLabel(0.00012, 'EUR', 'en')).toBe('€0.0001');
  });

  it('counts decimals without exponent notation, tiny or huge', () => {
    // String(1e21) is "1e+21" and String(1.2e-7) is "1.2e-7".
    expect(entryAmountLabel(1e21, 'EUR', 'en')).toBe('€1,000,000,000,000,000,000,000.00');
    // String(1.5e21) is "1.5e+21": its "5e+21" would count as five decimals.
    expect(entryAmountLabel(1.5e21, 'EUR', 'en')).toBe('€1,500,000,000,000,000,000,000.00');
    expect(entryAmountLabel(1.2e-7, 'EUR', 'en')).toBe('€0.00');
  });

  it('rounds exactly as numeric(17,4) does, past 15 significant digits too', () => {
    // Twelve integer digits keep the fourth decimal.
    expect(typedAmountLabel('123456789012.3456', 'EUR', 'en')).toBe('€123,456,789,012.3456');
    // Rounded once, at the fourth decimal: …0.000547 is stored as …0.0005.
    expect(typedAmountLabel('5051014270.000547', 'EUR', 'en')).toBe('€5,051,014,270.0005');
  });

  it('refuses an amount that is stored as zero', () => {
    expect(hasPositiveManualAmount('0.0000001', 'EUR')).toBe(false);
    expect(hasPositiveManualAmount('0.00004', 'EUR')).toBe(false);
    expect(hasPositiveManualAmount('0.00005', 'EUR')).toBe(true);
    // Just under half a ten-thousandth, as the server receives it: stored as 0.0000.
    expect(hasPositiveManualAmount('0.000049999999999999996', 'EUR')).toBe(false);
  });
});

describe('moneySign (#1744)', () => {
  it.each([
    ['en', 'EUR', '€', false],
    ['de', 'EUR', '€', true],
    ['fr', 'EUR', '€', true],
    ['en', 'CAD', 'CA$', false],
    ['de', 'CAD', 'CA$', true],
    ['fr', 'CAD', '$CA', true],
    ['nl', 'CAD', 'C$', false],
    ['uk', 'EUR', 'EUR', true],
    ['ja', 'JPY', '￥', false],
    // A code that is not a currency (a row booked in a coin) follows the figure, as formatMoney writes it.
    ['en', 'USDT', 'USDT', true],
    ['de', 'USDT', 'USDT', true],
  ])('in %s, %s is written "%s", after the figure: %s', (locale, currency, sign, after) => {
    expect(moneySign(currency, locale)).toEqual({ sign, after });
    // The same sign, on the same side, as the details step's label.
    const label = formatMoney(1234.5, currency, locale);
    expect(after ? label.endsWith(sign) : label.startsWith(sign)).toBe(true);
  });
});
