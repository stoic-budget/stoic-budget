import { BankSyncDedupeService } from '@/modules/bank-sync/bank-sync-dedupe.service';
import { IntelligentDeduplicationService } from '@/modules/parsing/services/intelligent-deduplication.service';

/**
 * The tolerant pass compares a pulled row with the account's stored rows: those
 * of its wallet, or without a wallet those it sent before (`<account>:` ids).
 */
describe('BankSyncDedupeService tolerant pass', () => {
  const row = {
    id: 'F-2',
    posted: new Date('2026-03-10T00:00:00Z'),
    amount: -2.9,
    description: 'Example Transit - Fare',
    payee: 'Example Transit - Fare',
    pending: false,
  };

  const setUp = () => {
    const find = vi.fn(async (_query: { where: Record<string, unknown> }) => [] as never[]);
    const service = new BankSyncDedupeService(
      { find } as never,
      { applyTolerantRules: () => ({ isMatch: false }) } as never,
      { getDedupDateToleranceDays: () => 3 } as never,
    );
    /** The `where` of the tolerant pass's query (the second; the first looks up ids). */
    const scope = () => find.mock.calls[1]?.[0].where;
    return { service, scope };
  };

  it('runs for an account without a wallet, on the ids it sent, LIKE wildcards escaped', async () => {
    const { service, scope } = setUp();
    await service.withoutKnownRows('ws-1', { id: 'ACT_1%', walletId: null } as never, [row], 'EUR');

    expect(scope()).not.toHaveProperty('walletId');
    expect(scope()).toMatchObject({ workspaceId: 'ws-1' });
    expect((scope()?.documentNumber as { value: string }).value).toBe('ACT\\_1\\%:%');
  });

  it("runs on the wallet's rows for an account with one", async () => {
    const { service, scope } = setUp();
    await service.withoutKnownRows('ws-1', { id: 'ACT-1', walletId: 'wallet-1' } as never, [row], 'EUR');

    expect(scope()).toMatchObject({ workspaceId: 'ws-1', walletId: 'wallet-1' });
    expect(scope()).not.toHaveProperty('documentNumber');
  });
});

/**
 * The tolerant pass drops a matched row without asking, so two payments for the
 * same money a few days apart, told apart only by a number, must both stay.
 */
describe('BankSyncDedupeService two payments told apart by a number', () => {
  const config = {
    getDedupDateToleranceDays: () => 3,
    getDedupAmountTolerancePercent: () => 2,
    getDedupTextSimilarityThreshold: () => 0.75,
  };
  const account = { id: 'ACT-1', walletId: 'wallet-1' } as never;
  const storedRow = (text: string) => ({
    id: 'stored-1',
    documentNumber: 'OTHER-PROVIDER:R-1',
    transactionDate: '2026-03-10',
    counterpartyName: text,
    paymentPurpose: text,
    debit: '12.00',
    credit: null,
    currency: 'EUR',
  });
  const pulled = (text: string) => ({
    id: 'R-2',
    posted: new Date('2026-03-12T00:00:00Z'),
    amount: -12,
    description: text,
    payee: text,
    pending: false,
  });
  const pull = (stored: string, incoming: string) => {
    // The first query looks up provider ids (none known), the second is the tolerant pass.
    const find = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([storedRow(stored)]);
    const service = new BankSyncDedupeService(
      { find } as never,
      new IntelligentDeduplicationService(config as never),
      config as never,
    );
    return service.withoutKnownRows('ws-1', account, [pulled(incoming)], 'EUR');
  };

  it.each([
    ['Taxi 12', 'Taxi 13'],
    ['Parking zone A1', 'Parking zone B2'],
    ['Metro line 4', 'Metro line 7'],
  ])('keeps "%s" and "%s" as two payments', async (stored, incoming) => {
    expect(await pull(stored, incoming)).toEqual([pulled(incoming)]);
  });

  it('still drops the same payment the bank sent again under a new id', async () => {
    expect(await pull('Taxi 12', 'Taxi 12')).toEqual([]);
  });
});
