import { describe, expect, it } from 'vitest';
import { mapReceiptToStatement } from './analytics-common';

const receipt = (currency: string) => ({
  id: 'r1',
  status: 'approved',
  subject: 'ACME Store',
  sender: 'ACME Store',
  receivedAt: '2026-02-10',
  parsedData: { amount: 7, currency, date: '2026-02-10' },
});

describe('mapReceiptToStatement', () => {
  it('keeps a code that is not a currency, reads an empty one as the fallback', () => {
    expect(mapReceiptToStatement(receipt('usdt') as never, 'EUR').currency).toBe('USDT');
    expect(mapReceiptToStatement(receipt('') as never, 'EUR').currency).toBe('EUR');
    expect(mapReceiptToStatement(receipt('gbp') as never, 'EUR').currency).toBe('GBP');
  });
});
