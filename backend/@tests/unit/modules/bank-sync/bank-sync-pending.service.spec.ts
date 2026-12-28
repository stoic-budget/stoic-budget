import { BankSyncPendingService } from '@/modules/bank-sync/bank-sync-pending.service';
import { IntelligentDeduplicationService } from '@/modules/parsing/services/intelligent-deduplication.service';
import type { Transaction } from '@/entities';

/**
 * Posting a hold in place: the booked version is checked against the
 * workspace's rows the way an import would check it, so a purchase also
 * booked by hand or by a statement upload is not counted twice.
 */
describe('BankSyncPendingService posting a hold', () => {
  const workspaceId = 'ws-1';
  const account = { id: 'ACT-P' } as never;
  const now = new Date('2026-11-20T12:00:00Z');
  const hold = {
    id: 'hold-1',
    workspaceId,
    documentNumber: 'ACT-P:AUTH-1',
    isPending: true,
    amount: '15.00',
    currency: 'USD',
    counterpartyName: 'ACME Store - Wireless Buds',
    transactionDate: '2026-11-18',
    statement: { accountNumber: '' },
  } as unknown as Transaction;
  const booked = {
    id: 'AUTH-1',
    posted: new Date('2026-11-19T00:00:00Z'),
    amount: -15,
    description: 'ACME Store - Wireless Buds',
    pending: false,
  };

  const setUp = (twins: { statement?: string; manual?: string }) => {
    const update = vi.fn();
    const manager = {
      // The statement row holds the first occurrence of the booked row's fingerprint.
      find: vi.fn(async (_entity: unknown, { where }: { where: { fingerprint: { value: string[] } } }) =>
        twins.statement
          ? [{ id: twins.statement, fingerprint: where.fingerprint.value[0], documentNumber: null }]
          : [],
      ),
      update,
      delete: vi.fn(),
      // Postgres answers a list: no rows booked from text messages here.
      query: vi.fn(async () => []),
    };
    const repository = {
      find: vi.fn(async ({ where }: { where: { isPending: boolean } }) => (where.isPending ? [hold] : [])),
      manager: { transaction: async (work: (m: typeof manager) => Promise<void>) => work(manager) },
    };
    const flagRepeats = vi.fn(async (drafts: Transaction[]) => {
      if (!twins.manual) return 0;
      drafts[0].isDuplicate = true;
      drafts[0].duplicateOfId = twins.manual;
      drafts[0].duplicateMatchType = 'manual_entry';
      return 1;
    });
    const service = new BankSyncPendingService(
      repository as never,
      { applyTolerantRules: () => ({ isMatch: false }) } as never,
      { reassess: vi.fn(async () => 0) } as never,
      { flagRepeats } as never,
    );
    const settle = () => service.settle(workspaceId, account, [booked], 'USD', now);
    const written = () => update.mock.calls[0][2] as Partial<Transaction>;
    return { settle, written, flagRepeats };
  };

  it('flags the booked hold a duplicate of a row booked by hand for the same money', async () => {
    const { settle, written, flagRepeats } = setUp({ manual: 'manual-1' });
    await settle();
    expect(flagRepeats).toHaveBeenCalledWith(
      [expect.objectContaining({ debit: 15, credit: null, currency: 'USD' })],
      workspaceId,
      // Read on the posting's own transaction, which holds the account's lock.
      expect.objectContaining({ update: expect.any(Function) }),
    );
    expect(written()).toMatchObject({
      isPending: false,
      isDuplicate: true,
      duplicateOfId: 'manual-1',
      duplicateMatchType: 'manual_entry',
    });
  });

  it('flags it a duplicate of a statement row with its fingerprint, without asking about hand-booked rows', async () => {
    const { settle, written, flagRepeats } = setUp({ statement: 'statement-row-1' });
    await settle();
    expect(flagRepeats).not.toHaveBeenCalled();
    expect(written()).toMatchObject({ isDuplicate: true, duplicateOfId: 'statement-row-1' });
  });

  it('books it as an ordinary row when nothing repeats it', async () => {
    const { settle, written } = setUp({});
    await settle();
    expect(written()).toMatchObject({ isPending: false });
    expect(written()).not.toHaveProperty('isDuplicate');
  });
});

/**
 * A booked row under a new id takes over the hold it resembles without asking,
 * so a ride told apart from the hold only by its number is another ride.
 */
describe('BankSyncPendingService pairing a hold with a renumbered booked row', () => {
  const workspaceId = 'ws-1';
  const account = { id: 'ACT-P' } as never;
  const now = new Date('2026-11-20T12:00:00Z');
  const config = {
    getDedupDateToleranceDays: () => 3,
    getDedupAmountTolerancePercent: () => 2,
    getDedupTextSimilarityThreshold: () => 0.75,
  };
  const holdText = 'Taxi 12';
  const hold = {
    id: 'hold-1',
    workspaceId,
    documentNumber: 'ACT-P:AUTH-1',
    isPending: true,
    amount: '12.00',
    debit: '12.00',
    credit: null,
    currency: 'USD',
    counterpartyName: holdText,
    paymentPurpose: holdText,
    transactionDate: '2026-11-17',
    statement: { accountNumber: '' },
  } as unknown as Transaction;
  const booked = (id: string, text: string) => ({
    id,
    posted: new Date('2026-11-19T00:00:00Z'),
    amount: -12,
    description: text,
    pending: false,
  });

  const settle = (rows: ReturnType<typeof booked>[]) => {
    const update = vi.fn();
    const manager = { find: vi.fn(async () => []), update, delete: vi.fn(), query: vi.fn(async () => []) };
    const repository = {
      find: vi.fn(async ({ where }: { where: { isPending: boolean } }) => (where.isPending ? [hold] : [])),
      manager: { transaction: async (work: (m: typeof manager) => Promise<void>) => work(manager) },
    };
    const service = new BankSyncPendingService(
      repository as never,
      new IntelligentDeduplicationService(config as never),
      { reassess: vi.fn(async () => 0) } as never,
      { flagRepeats: vi.fn(async () => 0) } as never,
    );
    return { result: service.settle(workspaceId, account, rows, 'USD', now), update };
  };

  it('imports a booked "Taxi 13" as its own ride and leaves the "Taxi 12" hold alone', async () => {
    const { result } = settle([booked('BOOK-13', holdText.replace('12', '13'))]);
    expect(await result).toMatchObject({ posted: [], incoming: [{ id: 'BOOK-13' }] });
  });

  it('posts the hold with its own ride when both rides book in one pull', async () => {
    const { result, update } = settle([
      booked('BOOK-13', holdText.replace('12', '13')),
      booked('BOOK-12', holdText),
    ]);
    expect(await result).toMatchObject({ posted: ['hold-1'], incoming: [{ id: 'BOOK-13' }] });
    expect(update.mock.calls[0][2]).toMatchObject({ documentNumber: 'ACT-P:BOOK-12' });
  });
});
