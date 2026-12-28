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
  const storedRow = (payee: string, purpose = payee) => ({
    id: 'stored-1',
    documentNumber: 'OTHER-PROVIDER:R-1',
    transactionDate: '2026-03-10',
    counterpartyName: payee,
    paymentPurpose: purpose,
    debit: '12.00',
    credit: null,
    currency: 'EUR',
  });
  const pulled = (payee: string, description = payee) => ({
    id: 'R-2',
    posted: new Date('2026-03-12T00:00:00Z'),
    amount: -12,
    description,
    payee,
    pending: false,
  });
  const pullRow = (stored: ReturnType<typeof storedRow>, incoming: ReturnType<typeof pulled>) => {
    // The first query looks up provider ids (none known), the second is the tolerant pass.
    const find = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([stored]);
    const service = new BankSyncDedupeService(
      { find } as never,
      new IntelligentDeduplicationService(config as never),
      config as never,
    );
    return service.withoutKnownRows('ws-1', account, [incoming], 'EUR');
  };
  const pull = (stored: string, incoming: string) => pullRow(storedRow(stored), pulled(incoming));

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

  it('keeps a payment to another IBAN for a like purpose', async () => {
    const incoming = pulled('FR7799887766554433228877665', 'Salary March Member Two');
    const stored = storedRow('DE00111122223333444455', 'Salary March Member One');

    expect(await pullRow(stored, incoming)).toEqual([incoming]);
  });

  it('drops a renumbered row whose payee is only the kind of operation', async () => {
    const purpose = 'ACME Store';

    expect(
      await pullRow(storedRow('Card payment', purpose), pulled('Card payment ACME', purpose)),
    ).toEqual([]);
  });

  it('keeps two rides told apart by a number when both payees are placeholders', async () => {
    const incoming = pulled('N/A', 'Taxi 13');

    expect(await pullRow(storedRow('Unknown', 'Taxi 12'), incoming)).toEqual([incoming]);
  });
});
