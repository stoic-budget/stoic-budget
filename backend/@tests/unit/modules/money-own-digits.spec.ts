import { describe, expect, it, vi } from 'vitest';
import { recordDrift } from '../../../src/modules/bank-sync/bank-sync-health';
import { buildConvertedCsv } from '../../../src/modules/custom-tables/helpers/statement-conversion';
import { readSpendingAccounts } from '../../../src/modules/forecast/paycheck-data';
import { formatMoney } from '../../../src/modules/notifications/notification-params';
import { monthlyCostCell } from '../../../src/modules/subscriptions/subscription-business-report';

const accountBalances = vi.hoisted(() => vi.fn());
vi.mock('../../../src/modules/dashboard/opening-balance', () => ({ accountBalances }));

const quote = (value: string) => value;

describe('amounts printed in the currency own digits', () => {
  it('writes the converted CSV with each row currency digits', () => {
    const row = { rowNumber: 1, transactionDate: new Date('2026-03-05'), merchant: 'ACME Store' };
    const csv = buildConvertedCsv([
      { ...row, purpose: '', article: null, amount: 12.346, currency: 'KWD' },
      { ...row, purpose: '', article: null, amount: 1235, currency: 'JPY' },
      { ...row, purpose: '', article: null, amount: 12.345, currency: 'EUR' },
    ])
      .toString('utf8')
      .split('\n');
    expect(csv[1]).toContain(',12.346,KWD');
    expect(csv[2]).toContain(',1235,JPY');
    expect(csv[3]).toContain(',12.35,EUR');
  });

  it('prints the monthly cost cell in the report currency digits', () => {
    const row = (monthlyCost: number) =>
      ({ monthlyCost, amount: 1, frequency: 'monthly', subscriptionCurrency: 'EUR' }) as never;
    expect(monthlyCostCell(row(12.346), undefined, quote, 'KWD')).toBe('12.346');
    expect(monthlyCostCell(row(1235), undefined, quote, 'JPY')).toBe('1235');
    expect(monthlyCostCell(row(12.345), undefined, quote, 'EUR')).toBe('12.35');
  });

  it('prints the planner account balance in its currency digits', async () => {
    accountBalances.mockResolvedValue([
      { id: 'a', name: 'Kuwait', currency: 'KWD', balance: 12.346, unconverted: [] },
      { id: 'b', name: 'Tokyo', currency: 'JPY', balance: 1235, unconverted: [] },
      { id: 'c', name: 'Home', currency: 'EUR', balance: 12.35, unconverted: [] },
    ]);
    const rows = await readSpendingAccounts({} as never, {} as never, 'ws');
    expect(rows.map(row => row.balance)).toEqual(['12.346', '1235', '12.35']);
  });

  it('prints the amount of an unknown currency code with two digits', () => {
    expect(formatMoney(12.345, 'ABCD', 'en')).toBe('12.35 ABCD');
  });

  it('keeps a bank balance drift at the currency own digits', () => {
    const drift = (currency: string, moved: number) => {
      const account = {
        balance: 100,
        balanceDate: '2026-03-01T00:00:00.000Z',
        driftSince: null,
        balanceDrift: null,
      } as never as Parameters<typeof recordDrift>[0];
      const remote = { balance: 100 + moved, currency } as Parameters<typeof recordDrift>[1];
      recordDrift(account, remote, [], new Date('2026-03-10T00:00:00Z'));
      return account.balanceDrift;
    };
    expect(drift('KWD', 12.346)).toBe(12.346);
    expect(drift('JPY', 1235)).toBe(1235);
    expect(drift('EUR', 12.346)).toBe(12.35);
  });
});
