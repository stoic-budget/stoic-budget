import { describe, expect, it } from 'vitest';
import { BankName } from '../../../../src/entities/statement.entity';
import {
  type RecentSourceRow,
  recentRowSource,
} from '../../../../src/modules/dashboard/recent-row-source';

const WALLET = 'ACME Wallet';
const NUMBER = 'XX00 0000 0000 0000 4821';

/** A row of a statement no parser recognised, with no account: what a typed-in row looks like. */
const row = (overrides: Partial<RecentSourceRow> = {}): RecentSourceRow => ({
  walletName: null,
  bankName: BankName.OTHER,
  accountNumber: null,
  statementId: 'st-1',
  rowKind: null,
  parsingDetails: null,
  ...overrides,
});

describe('recentRowSource', () => {
  it("names the row's account when it has one, whatever made the row", () => {
    const typedIn = row({ walletName: WALLET, parsingDetails: { detectedBy: 'manual-expense' } });

    expect(recentRowSource(typedIn)).toEqual({ account: WALLET, origin: 'manual' });
  });

  it('names a known bank with the last four digits', () => {
    expect(recentRowSource(row({ bankName: BankName.KASPI, accountNumber: NUMBER }))).toEqual({
      account: 'Kaspi •••• 4821',
      origin: 'file',
    });
  });

  it('a row typed in with no account names no bank: the card says "Manual entry"', () => {
    const typedIn = row({ parsingDetails: { detectedBy: 'manual-expense' } });

    expect(recentRowSource(typedIn)).toEqual({ account: null, origin: 'manual' });
  });

  it('a file no parser recognised, with no account, names no bank: the card says "Imported file"', () => {
    const csv = row({ parsingDetails: { detectedBy: 'generic-csv' } });

    expect(recentRowSource(csv)).toEqual({ account: null, origin: 'file' });
  });

  it('a file no parser recognised keeps its last four digits, without the word "Bank"', () => {
    expect(recentRowSource(row({ accountNumber: NUMBER }))).toEqual({
      account: '•••• 4821',
      origin: 'file',
    });
  });

  it('a placeholder account number is not a number to show', () => {
    expect(recentRowSource(row({ accountNumber: 'Unknown' }))).toEqual({
      account: null,
      origin: 'file',
    });
  });

  it('a receipt scan, a text message and a table say what they came from', () => {
    const made = (detectedBy: string) => recentRowSource(row({ parsingDetails: { detectedBy } }));

    expect(made('receipt-scan')).toEqual({ account: null, origin: 'receipt' });
    expect(made('sms')).toEqual({ account: null, origin: 'sms' });
    expect(made('custom-table-conversion')).toEqual({ account: null, origin: 'table' });
    // An import from another app is a file the person uploaded.
    expect(made('entity-import')).toEqual({ account: null, origin: 'file' });
  });

  it('a row with no statement: made in the app, booked from a receipt, or synced crypto', () => {
    const inApp = row({ statementId: null, bankName: null });
    const receipt = row({ statementId: null, bankName: null, rowKind: 'receipt' });
    const crypto = row({ statementId: null, bankName: null, rowKind: 'crypto' });

    expect(recentRowSource(inApp)).toEqual({ account: null, origin: 'manual' });
    expect(recentRowSource(receipt)).toEqual({ account: null, origin: 'receipt' });
    expect(recentRowSource(crypto)).toEqual({ account: null, origin: 'crypto' });
  });
});
