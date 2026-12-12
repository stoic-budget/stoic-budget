import { previewTotals } from '../../../src/modules/parsing/services/layout-template.service';

describe('teach preview totals', () => {
  it('adds rows of one currency', () => {
    const rows = [{ debit: 10, currency: 'eur' }, { credit: 4.5 }];
    expect(previewTotals(rows, 'EUR')).toEqual({ totalDebit: 10, totalCredit: 4.5 });
  });

  it('states no total for rows in two currencies', () => {
    const rows = [{ debit: 10 }, { debit: 25, currency: 'USD' }];
    expect(previewTotals(rows, 'EUR')).toEqual({ totalDebit: null, totalCredit: null });
  });
});
