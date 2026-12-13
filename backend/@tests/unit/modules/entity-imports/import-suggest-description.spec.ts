import { ImportSuggestService } from '@/modules/entity-imports/import-suggest.service';

const suggest = (headers: string[], row: string[]) =>
  new ImportSuggestService().suggest({ headers, samples: [row] });

describe('ImportSuggestService — a sheet with only a description for the payee', () => {
  it('maps a plain bank export: the description stands for the merchant', () => {
    const result = suggest(
      ['Date', 'Description', 'Amount', 'Currency'],
      ['2026-12-01', 'ACME Store - Wireless Buds', '-40.00', 'EUR'],
    );

    expect(result.target).toBe('transactions');
    expect(result.columns.map(column => column.role)).toEqual([
      'date',
      'merchant',
      'amount',
      'currency',
    ]);
  });

  it('leaves the description as the purpose when a merchant column exists', () => {
    const result = suggest(
      ['Date', 'Description', 'Merchant', 'Amount'],
      ['2026-12-01', 'Wireless buds', 'ACME Store', '-40.00'],
    );

    expect(result.columns.map(column => column.role)).toEqual([
      'date',
      'purpose',
      'merchant',
      'amount',
    ]);
  });
});
