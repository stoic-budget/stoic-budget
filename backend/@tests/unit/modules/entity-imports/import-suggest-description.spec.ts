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

  it('finds the description behind a notes column', () => {
    const result = suggest(
      ['Date', 'Notes', 'Description', 'Amount'],
      ['2026-12-01', 'Gift', 'ACME Store', '-40.00'],
    );

    expect(result.columns[2].role).toBe('merchant');
  });

  it('maps whole amounts such as -40', () => {
    const result = suggest(['Date', 'Description', 'Amount'], ['2026-12-01', 'ACME Store', '-40']);

    expect(result.columns.map(column => column.role)).toEqual(['date', 'merchant', 'amount']);
  });

  it.each(['Transaction ID', 'Transaction Type', 'Notes'])(
    'does not take "%s" for the payee',
    header => {
      const result = suggest(['Date', header, 'Amount'], ['2026-12-01', 'A-17', '-40.00']);

      expect(result.columns.map(column => column.role)).not.toContain('merchant');
    },
  );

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
