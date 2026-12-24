import type { TaxYearReport } from '@/app/lib/contracts';
import { describe, expect, it } from 'vitest';
import { formatCategories, formatNamedTotals, taxYearSection } from './prompt-format';

const row = (id: string, amount: number, currency: string, converted: number | null) => ({
  id,
  date: '2026-03-01',
  counterparty: `ACME ${id}`,
  categoryId: null,
  categoryName: null,
  type: 'expense' as const,
  amount,
  currency,
  converted,
  documentCount: 0,
  markedOnRow: false,
});

describe('taxYearSection', () => {
  it('ranks no row as largest while one has no rate', () => {
    const report: TaxYearReport = {
      year: 2026,
      currency: 'EUR',
      categories: [
        { categoryId: null, name: 'Office', type: 'expense', count: 2, total: null, documentCount: 0 },
      ],
      rows: [row('a', 10, 'EUR', 10), row('b', 9000, 'XTS', null)],
      total: { income: 0, expense: null },
      missingRateCurrencies: ['XTS'],
      missing: [{ currency: 'XTS', firstDay: '2026-03-01' }],
    };

    const text = taxYearSection(report);

    expect(text).toContain('Office (expense): unknown (no exchange rate)');
    expect(text).not.toContain('Largest');
    // In the report's own order, not by the face value of another currency.
    expect(text.indexOf('ACME a')).toBeLessThan(text.indexOf('ACME b'));
  });
});

describe('transaction counts in the prompt', () => {
  it('says "1 transaction", not "1 transactions" (#1815)', () => {
    const categories = [
      { name: 'Groceries', amount: 40, count: 1, isOther: false },
      { name: 'Transport', amount: 25, count: 2, isOther: false },
    ];
    expect(formatCategories(categories, 'EUR')).toBe(
      '1. Groceries: 40 EUR (1 transaction)\n2. Transport: 25 EUR (2 transactions)',
    );
    expect(formatNamedTotals([{ name: 'ACME Store', amount: 12, count: 1 }], 'EUR', 5)).toBe(
      '1. ACME Store: 12 EUR (1 transaction)',
    );
  });
});
