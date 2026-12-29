import { describe, expect, it } from 'vitest';
import type { ReceiptRecord } from '@/app/lib/api';
import { formatStoredDate } from '@/app/lib/user-format-store';
import { buildInitialForm, receiptOriginLine } from './receipt-form';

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

describe('receiptOriginLine', () => {
  const templates = {
    upload: 'Uploaded on {date}',
    telegram: 'Sent via Telegram on {date}',
    email: 'Received by e-mail on {date}',
    peppol: 'Received via Peppol on {date}',
  };
  const receivedAt = '2026-12-23T10:00:00.000Z';
  const day = formatStoredDate(receivedAt);

  it('says how the receipt came in, in words, never the stored source', () => {
    expect(receiptOriginLine({ source: 'scan', receivedAt }, templates)).toBe(`Uploaded on ${day}`);
    expect(receiptOriginLine({ source: 'upload', receivedAt }, templates)).toBe(
      `Uploaded on ${day}`,
    );
    expect(receiptOriginLine({ source: 'imap', receivedAt }, templates)).toBe(
      `Received by e-mail on ${day}`,
    );
    expect(receiptOriginLine({ source: 'telegram', receivedAt }, templates)).not.toContain(
      'telegram ·',
    );
  });
});
