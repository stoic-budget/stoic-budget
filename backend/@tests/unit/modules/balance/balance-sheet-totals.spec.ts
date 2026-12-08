import { sheetTotals } from '../../../../src/modules/balance/balance-sheet-totals';

const converter = { missing: [], missingFrom: () => [] } as never;

describe('the balance sheet totals', () => {
  it('keep the third digit of a dinar sheet', () => {
    const section = { amount: 12.3456 } as never;
    const totals = sheetTotals([section], [], converter, new Set(), 'KWD');

    expect(totals.assets.total).toBe(12.346);
    expect(totals.difference).toBe(12.346);
  });
});
