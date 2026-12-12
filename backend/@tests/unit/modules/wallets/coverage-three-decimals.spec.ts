import {
  type CoverageInput,
  computeCoverage,
} from '../../../../src/modules/wallets/statement-coverage';

const month = (id: string, from: string, to: string, start: number, end: number): CoverageInput => ({
  id,
  fileName: `${id}.pdf`,
  from,
  to,
  rowsFrom: null,
  rowsTo: null,
  source: 'manual',
  status: 'completed',
  balanceStart: start,
  balanceEnd: end,
  counted: end - start,
  pending: 0,
  copies: 0,
  rowCount: 0,
  fileHash: `hash-${id}`,
  sourceAccountIndex: null,
  createdAt: `2026-04-0${id.length}T00:00:00.000Z`,
  duplicateRowsOf: [],
});

/** The next month opens `gap` above where January closed, and January's rows miss `gap`. */
const coverage = (currency: string, gap: number) =>
  computeCoverage(
    'wallet-1',
    currency,
    [
      { ...month('a', '2026-01-01', '2026-01-31', 10, 20), counted: 10 - gap },
      month('bb', '2026-02-01', '2026-02-28', 20 + gap, 30),
    ],
    '2026-03-01',
  );

describe('statement coverage in a currency with three decimals', () => {
  it('shows a gap of four fils in the chain and in the movement', () => {
    const result = coverage('KWD', 0.004);

    expect(result.chainBreaks).toMatchObject([{ difference: 0.004 }]);
    expect(result.movementMismatches).toMatchObject([{ difference: 0.004, counted: 9.996 }]);
    expect(result.unexplained).toBe(0.008);
  });

  it('keeps less than half a fils quiet', () => {
    expect(coverage('KWD', 0.0004)).toMatchObject({ chainBreaks: [], movementMismatches: [] });
  });

  it.each([
    [0.004, 0],
    [0.006, 1],
  ])('reads %s of a euro as before', (gap, found) => {
    const result = coverage('EUR', gap);

    expect(result.chainBreaks).toHaveLength(found);
    expect(result.movementMismatches).toHaveLength(found);
  });
});

describe('two statements of one period whose closing balances differ by four of the third decimal', () => {
  const twice = (currency: string) =>
    computeCoverage(
      'wallet-1',
      currency,
      [
        month('a', '2026-01-01', '2026-01-31', 10, 20),
        month('bb', '2026-01-01', '2026-01-31', 10, 20.004),
      ],
      '2026-03-01',
    ).periods.map(period => period.duplicateOf?.kind ?? null);

  it('are two statements in dinars', () => {
    expect(twice('KWD')).toEqual([null, null]);
  });

  it('are the same month twice in euros', () => {
    expect(twice('EUR')).toEqual([null, 'same_range']);
  });
});
