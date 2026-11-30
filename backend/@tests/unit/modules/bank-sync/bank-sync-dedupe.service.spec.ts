import { BankSyncDedupeService } from '@/modules/bank-sync/bank-sync-dedupe.service';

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
