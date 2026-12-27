import { describe, expect, it } from 'vitest';

import {
  ALWAYS_ALLOW_STATEMENT_DUPLICATES,
  STATEMENTS_OPEN_EXPENSE_DRAWER_EVENT,
  WORLD_CURRENCY_CODES,
  buildCurrencySearchIndex,
  computeManualAmountFontSize,
  currencyFollowsAmount,
  entryAmountLabel,
  hasPositiveManualAmount,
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

  it('knows where the currency goes', () => {
    expect(currencyFollowsAmount('EUR', 'en')).toBe(false);
    expect(currencyFollowsAmount('EUR', 'de')).toBe(true);
    expect(currencyFollowsAmount('EUR', 'fr')).toBe(true);
  });
});
