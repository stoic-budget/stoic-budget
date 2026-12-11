import { describe, expect, it } from 'vitest';
import type { ReceiptRecord } from '@/app/lib/api';
import { buildInitialForm } from './receipt-form';

const receipt = (currency: string | null) =>
  ({ id: 'r-1', parsedData: { vendor: 'ACME Store', amount: '12.345', currency } }) as unknown as ReceiptRecord;

describe('buildInitialForm', () => {
  it('opens a receipt with no currency in the workspace currency', () => {
    expect(buildInitialForm(receipt(null), 'KWD').currency).toBe('KWD');
    expect(buildInitialForm(receipt(''), 'KWD').currency).toBe('KWD');
    expect(buildInitialForm(null, 'KWD').currency).toBe('KWD');
  });

  it('keeps the currency the receipt names', () => {
    expect(buildInitialForm(receipt('USD'), 'KWD').currency).toBe('USD');
  });
});
