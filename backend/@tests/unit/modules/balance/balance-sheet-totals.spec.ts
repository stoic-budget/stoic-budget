import { sheetTotals } from '../../../../src/modules/balance/balance-sheet-totals';

const converter = { missing: [], missingFrom: () => [] } as never;

describe('the balance sheet totals', () => {
  it('keep the third digit of a dinar sheet', () => {
    const section = { amount: 12.3456 } as never;
    const totals = sheetTotals([section], [], converter, new Set(), 'KWD');

    expect(totals.assets.total).toBe(12.346);
    expect(totals.difference).toBe(12.346);
  });

  it('add up the whole-yen lines a yen sheet shows, so the lines and the total agree', () => {
    const lines = [{ amount: 10 }, { amount: 10 }] as never[];
    const totals = sheetTotals(lines, [], converter, new Set(), 'JPY');

    expect(totals.assets.total).toBe(20);
    expect(totals.difference).toBe(20);
  });
});
