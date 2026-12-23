import {
  lostOf,
  noAmountReason,
  validateParsedStatement,
} from '@/modules/parsing/helpers/statement-validation.helper';
import type { ParsedTransaction } from '@/modules/parsing/interfaces/parsed-statement.interface';

const row = (amounts: Partial<ParsedTransaction>): ParsedTransaction => ({
  transactionDate: new Date(2025, 0, 2),
  counterpartyName: 'ACME Store',
  paymentPurpose: 'ACME Store',
  currency: 'USD',
  ...amounts,
});

const rows = [row({ credit: 200 }), row({ debit: 100 })];
const balances = { balanceStart: 1000, balanceEnd: 1100 };

describe('validateParsedStatement', () => {
  it('passes a statement that reconciles and whose checks passed', () => {
    const result = validateParsedStatement(balances, rows, {
      tolerance: 0.01,
      dropInfo: { rawCount: 2, droppedCount: 0 },
      checks: [{ code: 'balance_chain', passed: true }],
    });
    expect(result).toMatchObject({ passed: true, warnings: [], reasonCodes: [] });
  });

  it('gives each failed check a reason code and a warning saying where', () => {
    const result = validateParsedStatement(balances, rows, {
      tolerance: 0.01,
      checks: [
        { code: 'balance_chain', passed: false, detail: { row: 3, date: '04/01', expected: 1110, actual: 1050 } },
        { code: 'printed_totals', passed: false, detail: { side: 'debits', expected: 50.25, actual: 50 } },
        { code: 'section_totals', passed: false, detail: { side: 'credits', expected: 100, actual: 90 } },
        { code: 'printed_balances', passed: false, detail: { side: 'end', expected: 900, actual: 950 } },
        { code: 'dates_in_period', passed: false, detail: { row: 2, date: '2026-02-04' } },
      ],
    });
    expect(result.passed).toBe(false);
    expect(result.reasonCodes).toEqual([
      'balance_chain',
      'printed_totals',
      'section_totals',
      'printed_balances',
      'dates_in_period',
    ]);
    expect(result.warnings).toEqual([
      'Balance chain broken at row 3 (04/01): expected 1110.00 got 1050.00',
      'Printed totals mismatch: debits expected 50.25 got 50.00',
      'Section total mismatch: credits expected 100.00 got 90.00',
      'Printed balance mismatch: end expected 900.00 got 950.00',
      'Row 2 dated 2026-02-04 falls outside the statement period',
    ]);
  });

  it('names a balance that does not reconcile and rows lost to validation', () => {
    expect(
      validateParsedStatement({ balanceStart: 1000, balanceEnd: 1500 }, rows, { tolerance: 0.01 })
        .reasonCodes,
    ).toEqual(['balance_mismatch']);
    const dropInfo = (rawCount: number, droppedCount: number) => ({ rawCount, droppedCount });
    const codes = (kept: ParsedTransaction[], info: { rawCount: number; droppedCount: number }, meta = balances) =>
      validateParsedStatement(meta, kept, { tolerance: 0.01, dropInfo: info }).reasonCodes;
    expect(codes([], dropInfo(3, 3), {} as typeof balances)).toEqual(['no_rows_kept']);
    expect(codes([row({ credit: 100 })], dropInfo(3, 2), { balanceStart: 1000, balanceEnd: 1100 })).toEqual([
      'rows_dropped',
    ]);
    expect(codes([], dropInfo(0, 0), { balanceStart: 1000 } as typeof balances)).toEqual([
      'nothing_extracted',
    ]);
  });

  it('holds a statement without balances for review on any dropped row (#636)', () => {
    const kept = [row({ credit: 100 }), row({ credit: 100 }), row({ credit: 100 })];
    const codes = (meta: Partial<typeof balances>, droppedCount: number) =>
      validateParsedStatement(meta as typeof balances, kept, {
        tolerance: 0.01,
        dropInfo: { rawCount: 4, droppedCount },
      }).reasonCodes;

    expect(codes({}, 1)).toEqual(['rows_dropped']);
    // A zero row (a card check) dropped carries no money: nothing to review.
    expect(
      validateParsedStatement({} as typeof balances, kept, {
        tolerance: 0.01,
        dropInfo: { rawCount: 4, droppedCount: 1, lostCount: 0 },
      }).reasonCodes,
    ).toEqual([]);
    expect(codes({}, 0)).toEqual([]);
    // With both balances, one lost row of four shows as a balance gap instead.
    expect(codes({ balanceStart: 1000, balanceEnd: 1300 }, 1)).toEqual([]);
  });

  it('reconciles the booked rows only: a pending one is in neither balance (#1821)', () => {
    const pending = row({ debit: 25, pending: true });
    const result = validateParsedStatement(balances, [...rows, pending], { tolerance: 0.01 });
    expect(result).toMatchObject({ passed: true, reasonCodes: [] });

    const booked = validateParsedStatement(balances, [...rows, { ...pending, pending: false }], {
      tolerance: 0.01,
    });
    expect(booked.reasonCodes).toContain('balance_mismatch');
  });

  it('does not reconcile rows in several currencies', () => {
    const mixed = [row({ credit: 200 }), row({ debit: 100, currency: 'EUR' })];
    expect(validateParsedStatement(balances, mixed, { tolerance: 0.01 }).reasonCodes).toEqual([
      'mixed_currencies',
    ]);
  });
});

describe('noAmountReason', () => {
  it('counts a figure the parser could not read as a lost row, an empty one not', () => {
    const unreadable = noAmountReason(row({ debit: Number.NaN }));
    const empty = noAmountReason(row({}));
    expect(unreadable).toBe('unreadable amount');
    expect(empty).toBe('no debit/credit amount');
    expect(lostOf([{ reason: `tx#1: skipped (${unreadable})` }, { reason: `tx#2: skipped (${empty})` }])).toBe(1);
  });
});

describe('validateParsedStatement and the sides check', () => {
  it('holds a statement whose file does not say money in or out (#1133)', () => {
    const result = validateParsedStatement({}, rows, {
      tolerance: 0.01,
      checks: [{ code: 'amount_sides', passed: false }],
    });
    expect(result.passed).toBe(false);
    expect(result.reasonCodes).toEqual(['amount_sides']);
    expect(result.warnings[0]).toMatch(/does not show which amounts are money in and which are money out/);
  });

  it("says a card's purchases may have been read as money in", () => {
    const result = validateParsedStatement({}, rows, {
      tolerance: 0.01,
      checks: [{ code: 'amount_sides', passed: false, detail: { side: 'credits' } }],
    });
    expect(result.reasonCodes).toEqual(['amount_sides']);
    expect(result.warnings[0]).toMatch(/purchases may have been read as money in/);
  });
});

describe('validateParsedStatement and the decimal mark question (#1139)', () => {
  it('holds a statement whose figures leave the decimal mark open, naming one of them', () => {
    const result = validateParsedStatement({}, rows, {
      tolerance: 0.01,
      checks: [{ code: 'decimal_mark', passed: false, detail: { example: '1,500' } }],
    });
    expect(result.passed).toBe(false);
    expect(result.reasonCodes).toEqual(['decimal_mark']);
    expect(result.warnings[0]).toMatch(/Amounts like 1,500 can be read two ways/);
  });
});
