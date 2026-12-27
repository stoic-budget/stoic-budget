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
  splitGroupId: null,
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
    const fakeReceipts = (transactionIds: string[], splitGroupId: string | null = null) => ({
      find: vi.fn(async () =>
        transactionIds.map(transactionId => ({ transactionId, transaction: { splitGroupId } })),
      ),
    });

    it('asks only about rows with no statement, in the workspace, and marks the booked ones', async () => {
      const typed = { ...row({ statementId: null, bankName: null }), id: 'tx-typed' };
      const booked = { ...row({ statementId: null, bankName: null }), id: 'tx-booked' };
      const csv = { ...row(), id: 'tx-csv' };
      const receipts = fakeReceipts(['tx-booked']);

      const sourceOf = await recentRowSources(receipts as never, WORKSPACE, [typed, booked, csv]);

      const [{ where }] = receipts.find.mock.calls[0] as unknown as [{ where: any[] }];
      expect(where).toHaveLength(1);
      expect(where[0].workspaceId).toBe(WORKSPACE);
      expect(where[0].transactionId.value).toEqual(['tx-typed', 'tx-booked']);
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

    it('a part split off a row a receipt booked is a receipt too', async () => {
      const part = { ...row({ statementId: null, bankName: null, splitGroupId: 'g-1' }), id: 'part-1' };
      const other = { ...row({ statementId: null, bankName: null, splitGroupId: 'g-2' }), id: 'x-1' };
      const receipts = fakeReceipts(['part-0'], 'g-1');

      const sourceOf = await recentRowSources(receipts as never, WORKSPACE, [part, other]);

      const [{ where }] = receipts.find.mock.calls[0] as unknown as [{ where: any[] }];
      // The group is asked about within the workspace, as the rows are.
      expect(where[1].workspaceId).toBe(WORKSPACE);
      expect(where[1].transaction.workspaceId).toBe(WORKSPACE);
      expect(where[1].transaction.splitGroupId.value).toEqual(['g-1', 'g-2']);
      expect(sourceOf(part).origin).toBe('receipt');
      expect(sourceOf(other).origin).toBe('manual');
    });
  });

  it('a row a bank feed brought in says so, and shows no digits of the provider\'s account id', () => {
    const synced = row({ accountNumber: 'ACT-4821', parsingDetails: { bankSync: true } });

    expect(recentRowSource(synced)).toEqual({ account: null, origin: 'sync' });
    expect(recentRowSource({ ...synced, walletName: WALLET })).toEqual({
      account: WALLET,
      origin: 'sync',
    });
  });
});
