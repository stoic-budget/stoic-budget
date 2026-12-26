import { describe, expect, it, vi } from 'vitest';
import { BankName } from '../../../../src/entities/statement.entity';
import {
  type RecentSourceRow,
  recentRowSource,
  recentRowSources,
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

  it('a row with no statement: made in the app, booked from a receipt, a fee, or synced crypto', () => {
    const inApp = row({ statementId: null, bankName: null });

    expect(recentRowSource(inApp)).toEqual({ account: null, origin: 'manual' });
    expect(recentRowSource(inApp, true)).toEqual({ account: null, origin: 'receipt' });
    // The fee the app books beside a transfer: nobody typed it in.
    expect(recentRowSource({ ...inApp, rowKind: 'fee' })).toEqual({ account: null, origin: 'fee' });
    expect(recentRowSource({ ...inApp, rowKind: 'crypto' })).toEqual({
      account: null,
      origin: 'crypto',
    });
  });

  it('a receipt scan whose vendor looks like a bank names no bank: it is a receipt', () => {
    const scan = row({ bankName: BankName.KASPI, parsingDetails: { detectedBy: 'receipt-scan' } });

    expect(recentRowSource(scan)).toEqual({ account: null, origin: 'receipt' });
  });

  describe('recentRowSources', () => {
    const WORKSPACE = 'ws-1';
    const fakeReceipts = (transactionIds: string[]) => ({
      find: vi.fn(async () => transactionIds.map(transactionId => ({ transactionId }))),
    });

    it('asks only about rows with no statement, in the workspace, and marks the booked ones', async () => {
      const typed = { ...row({ statementId: null, bankName: null }), id: 'tx-typed' };
      const booked = { ...row({ statementId: null, bankName: null }), id: 'tx-booked' };
      const csv = { ...row(), id: 'tx-csv' };
      const receipts = fakeReceipts(['tx-booked']);

      const sourceOf = await recentRowSources(receipts as never, WORKSPACE, [typed, booked, csv]);

      const [{ where }] = receipts.find.mock.calls[0] as unknown as [{ where: Record<string, any> }];
      expect(where.workspaceId).toBe(WORKSPACE);
      expect(where.transactionId.value).toEqual(['tx-typed', 'tx-booked']);
      expect(sourceOf(typed).origin).toBe('manual');
      expect(sourceOf(booked).origin).toBe('receipt');
      expect(sourceOf(csv).origin).toBe('file');
    });

    it('asks nothing when every row has a statement', async () => {
      const receipts = fakeReceipts([]);

      const sourceOf = await recentRowSources(receipts as never, WORKSPACE, [{ ...row(), id: 'tx' }]);

      expect(receipts.find).not.toHaveBeenCalled();
      expect(sourceOf({ ...row(), id: 'tx' }).origin).toBe('file');
    });
  });
});
