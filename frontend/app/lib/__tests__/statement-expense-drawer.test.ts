import { describe, expect, it } from 'vitest';

import {
  ALWAYS_ALLOW_STATEMENT_DUPLICATES,
  STATEMENTS_OPEN_EXPENSE_DRAWER_EVENT,
  WORLD_CURRENCY_CODES,
  buildCurrencySearchIndex,
  computeManualAmountFontSize,
  getCurrencySymbolForCode,
  hasPositiveManualAmount,
  resolveExpenseDrawerMode,
  sanitizeManualAmountInput,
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

  it('returns symbol for selected currency code', () => {
    expect(getCurrencySymbolForCode('ILS')).not.toBe('ILS');
    expect(getCurrencySymbolForCode('KZT').length).toBeGreaterThan(0);
  });

  it('reduces manual amount font size as value grows', () => {
    const shortValueSize = computeManualAmountFontSize('1');
    const mediumValueSize = computeManualAmountFontSize('123456');
    const longValueSize = computeManualAmountFontSize('123456789012');

    expect(shortValueSize).toBeGreaterThan(mediumValueSize);
    expect(mediumValueSize).toBeGreaterThan(longValueSize);
    expect(longValueSize).toBeGreaterThanOrEqual(24);
  });

  it('leaves room for a currency code shown in place of a symbol', () => {
    const withGlyph = computeManualAmountFontSize('50.00', '€');
    const withCode = computeManualAmountFontSize('50.00', 'CHF');

    expect(computeManualAmountFontSize('50.00')).toBe(withGlyph);
    expect(withCode).toBeLessThan(withGlyph);
    // symbol (3 letters) + gap + digits must fit the 290 px layout
    expect((3 * 0.72 + 0.35 + 5 * 0.62) * withCode).toBeLessThanOrEqual(290);
  });
});
