import { describe, expect, it } from 'vitest';
import { buildResult } from './mark-paid-result';
import { formatMoney, outstandingOf } from './payables-utils';

const paying = (amount: string, feeAmount: string, outstanding: number, currency: string) =>
  buildResult('plain', {
    transactionId: null,
    cash: { walletId: null, paidOn: '2026-01-05', categoryId: '' },
    amount: { amount, feeAmount },
    outstanding,
    currency,
  });

describe('a bill in a currency with three decimals', () => {
  it('sends a part payment and its fee to the fils', () => {
    expect(paying('50.125', '0.125', 100.125, 'KWD')).toMatchObject({
      kind: 'payment',
      payload: { amount: 50.125, feeAmount: 0.125 },
    });
  });

  it('is not settled while four fils are open', () => {
    expect(paying('100.121', '', 100.125, 'KWD')).toMatchObject({ kind: 'payment' });
    expect(paying('100.125', '', 100.125, 'KWD')).toMatchObject({ kind: 'full' });
    expect(paying('100.129', '', 100.125, 'KWD')).toBeNull();
  });

  it('reads a euro as before', () => {
    expect(paying('50.125', '', 100, 'EUR')).toMatchObject({ payload: { amount: 50.13 } });
    expect(paying('99.996', '', 100, 'EUR')).toMatchObject({ kind: 'full' });
  });

  it('shows and owes all three decimals', () => {
    expect(formatMoney(12.345, 'KWD', 'en')).toContain('12.345');
    expect(formatMoney(12.345, 'EUR', 'en')).toBe('€12.35');
    expect(formatMoney(1500, 'JPY', 'en')).toBe('¥1,500');
    expect(outstandingOf({ amount: '100.125', paidAmount: '50', currency: 'KWD' })).toBe(50.125);
  });
});
