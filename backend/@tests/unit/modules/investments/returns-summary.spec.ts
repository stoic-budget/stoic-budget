import { periodRow, summarize, type TrackedSource } from '@/modules/investments/returns-summary';

const source = (liveValue: number | null): TrackedSource =>
  ({
    kind: 'account',
    id: 'acc-1',
    name: 'Broker',
    accountId: 'acc-1',
    liveValue,
    flows: [{ date: '2026-02-01', value: 100, kind: 'contribution' }],
    blockers: [],
    notes: [],
  }) as never;

describe('returns rows of a source with an unrated holding', () => {
  it('shows no end value and no gain, not 0 and a loss', () => {
    const row = periodRow(source(null), 500, '2026-01-01', '2026-03-01');

    expect(row.endValue).toBeNull();
    expect(row.gain).toBeNull();
    expect(row.contributions).toBe(100);
  });

  it('keeps a rated source as before', () => {
    const row = periodRow(source(700), 500, '2026-01-01', '2026-03-01');

    expect(row.endValue).toBe(700);
    expect(row.gain).toBe(100);
  });

  it('adds only the sources in the return to the summary', () => {
    const summary = summarize([{ source: source(700), startValue: 500 }], '2026-01-01', '2026-03-01', []);

    expect(summary.endValue).toBe(700);
  });
});
