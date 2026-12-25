import { describe, expect, it } from 'vitest';
import { detectRecurringIncome } from '../../../../src/modules/forecast/forecast.engine';
import { paydayEvents } from '../../../../src/modules/forecast/forecast-paydays';
import { incomeStreams, streamKey } from '../../../../src/modules/forecast/income-streams';

describe('paydayEvents', () => {
  it('marks a late payday of a 1st-and-15th payer as overdue on today (#2031)', () => {
    const today = '2026-12-17';
    const rows = ['07', '08', '09', '10', '11'].flatMap(month =>
      ['01', '15'].map(day => ({
        counterpartyName: 'ACME Payroll',
        amount: 2000,
        currency: 'EUR',
        transactionDate: `2026-${month}-${day}`,
      })),
    );
    rows.push({ ...rows[0], transactionDate: '2026-12-01' });
    const recurring = detectRecurringIncome(rows, today).map(income => ({
      ...income,
      sourceId: 'acme',
    }));

    const events = paydayEvents(recurring, rows, today, '2027-01-31');

    expect(events.map(event => [event.date, event.isOverdue ?? false])).toEqual([
      [today, true],
      ['2027-01-01', false],
      ['2027-01-15', false],
    ]);
  });
});

describe('incomeStreams', () => {
  it('keeps a payer whose name starts with a bar, and drops a row with no name (#2031)', () => {
    const named = { counterpartyName: '| ACME Payroll', amount: 1, currency: 'EUR', transactionDate: '2026-12-01' };
    const unnamed = { ...named, counterpartyName: '  ' };
    expect([...incomeStreams([named, unnamed]).keys()]).toEqual([streamKey(named)]);
  });
});
