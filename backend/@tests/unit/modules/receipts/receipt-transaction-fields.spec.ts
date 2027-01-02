import { describe, expect, it } from 'vitest';
import {
  receiptTransactionFields,
  withReceiptEdits,
} from '../../../../src/modules/receipts/helpers/receipt-transaction-fields';

const receipt = (currency: string | undefined) =>
  ({ parsedData: { vendor: 'ACME Store', amount: 7, currency }, subject: 'ACME Store' }) as never;
const currencyOf = (currency: string | undefined) =>
  receiptTransactionFields(receipt(currency), 'ws', 'GBP').currency;

describe('receiptTransactionFields currency', () => {
  it('keeps the scanned code, trimmed and upper-cased, even when it is not a currency', () => {
    expect(currencyOf('usdt')).toBe('USDT');
    expect(currencyOf(' eur ')).toBe('EUR');
  });

  it('reads an empty code as the workspace’s', () => {
    expect(currencyOf('')).toBe('GBP');
    expect(currencyOf(undefined)).toBe('GBP');
  });
});

describe('withReceiptEdits and the lines read off a photo', () => {
  const draftLineItems = [{ description: 'Wireless Buds', amount: 40 }];

  it('keeps the draft when the form is saved without it', () => {
    const saved = withReceiptEdits(
      { amount: 40, lineItems: [], draftLineItems },
      { amount: 45, lineItems: [] },
      'EUR',
    );
    expect(saved).toMatchObject({ amount: 45, lineItems: [], draftLineItems });
  });

  it('takes no draft from the client', () => {
    const sent = [{ description: 'Charging Case', amount: 10 }];
    const saved = withReceiptEdits({ draftLineItems }, { draftLineItems: sent }, 'EUR');
    expect(saved.draftLineItems).toEqual(draftLineItems);
    expect(withReceiptEdits({}, { draftLineItems: sent }, 'EUR').draftLineItems).toBeUndefined();
  });
});

describe('withReceiptEdits and a photo that could not be read', () => {
  const unread = { validationIssues: ['scan_not_read', 'date_order_guessed:2026-07-08:2026-08-07'] };
  const issuesAfter = (edits: Record<string, unknown>) =>
    withReceiptEdits(unread, edits, 'EUR').validationIssues;

  it('says so until the amount and the date are filled in', () => {
    expect(issuesAfter({ amount: 40 })).toContain('scan_not_read');
    expect(issuesAfter({ date: '2026-11-18' })).toContain('scan_not_read');
    expect(issuesAfter({ amount: 40, date: '2026-11-18' })).toEqual([unread.validationIssues[1]]);
  });
});
