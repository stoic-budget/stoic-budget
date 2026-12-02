import { recheckedChecks } from '@/modules/parsing/helpers/statement-recheck.helper';
import type { ParseCheck } from '@/modules/parsing/interfaces/parsed-statement.interface';

const printedDebits = 1035.33;
const chain: ParseCheck = {
  code: 'balance_chain',
  passed: false,
  detail: { row: 4, date: '07 Sep', expected: 894520.53, actual: 894492.26 },
};
const totals: ParseCheck = {
  code: 'printed_totals',
  passed: false,
  detail: { side: 'debits', expected: printedDebits, actual: 611.96 },
};
const period: ParseCheck = { code: 'dates_in_period', passed: true };

const openMark: ParseCheck = { code: 'decimal_mark', passed: false, detail: { example: '1,500' } };

describe('statement-recheck.helper', () => {
  it('holds the decimal mark question open until a mark is chosen (#1139)', () => {
    expect(recheckedChecks([openMark], { debits: 0, credits: 0 }, false)).toEqual([openMark]);
    expect(recheckedChecks([openMark], { debits: 0, credits: 0 }, true)).toEqual([openMark]);
    expect(recheckedChecks([openMark], { debits: 0, credits: 0 }, false, ',')).toEqual([
      { ...openMark, passed: true },
    ]);
  });

  it('holds a failed printed total against the new sum of its side', () => {
    const fixed = recheckedChecks([totals], { debits: printedDebits, credits: 0 }, false);
    expect(fixed).toEqual([{ ...totals, passed: true, detail: { ...totals.detail, actual: printedDebits } }]);
    const still = recheckedChecks([totals], { debits: 900, credits: 0 }, false);
    expect(still[0]).toMatchObject({ passed: false, detail: { actual: 900 } });
  });

  it('leaves the running balance to the balance equation once both balances are known', () => {
    expect(recheckedChecks([chain, period], { debits: 0, credits: 0 }, true)).toEqual([period]);
    // Without them nothing stands in for it: it stays for a person to confirm.
    expect(recheckedChecks([chain, period], { debits: 0, credits: 0 }, false)).toEqual([chain, period]);
  });

  describe('a file that did not say money in or out (#1133)', () => {
    const unsigned: ParseCheck = { code: 'amount_sides', passed: false };
    const card: ParseCheck = { code: 'amount_sides', passed: false, detail: { side: 'credits' } };

    it('passes once a row is set to money out, and not before', () => {
      const fixed = recheckedChecks([unsigned], { debits: 48.6, credits: 2000, debitRows: 2, creditRows: 1 }, false);
      expect(fixed).toEqual([{ code: 'amount_sides', passed: true }]);
      const still = recheckedChecks([unsigned], { debits: 0, credits: 2048.6, debitRows: 0, creditRows: 3 }, false);
      expect(still).toEqual([unsigned]);
    });

    it("passes a card's once money in no longer outweighs money out", () => {
      const fixed = recheckedChecks([card], { debits: 168.6, credits: 48.6, debitRows: 3, creditRows: 1 }, false);
      expect(fixed).toEqual([{ ...card, passed: true }]);
      const tie = recheckedChecks([card], { debits: 48.6, credits: 48.6, debitRows: 1, creditRows: 2 }, false);
      expect(tie).toEqual([{ ...card, passed: true }]);
      const still = recheckedChecks([card], { debits: 48.6, credits: 168.6, debitRows: 3, creditRows: 1 }, false);
      expect(still).toEqual([card]);
    });
  });
});
