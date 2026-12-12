import { describe, expect, it } from 'vitest';
import { receiptTransactionFields } from '../../../../src/modules/receipts/helpers/receipt-transaction-fields';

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
