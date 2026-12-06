import { type Transaction, TransactionType } from '@/entities/transaction.entity';
import { GoalTransactionLinkService } from '@/modules/goals/goal-transaction-link.service';
import { pinZone } from '../../pin-zone';

describe.each(['America/New_York', 'UTC', 'Europe/Berlin'])('a linked row in %s', zone => {
  pinZone(zone);

  it('keeps its own day on the contribution after an edit', async () => {
    const update = vi.fn(async () => ({ affected: 1 }));
    const row = {
      id: 'tx-1',
      workspaceId: 'ws-1',
      transactionType: TransactionType.INCOME,
      credit: 40,
      amount: 40,
      currency: 'EUR',
      // A `date` column arrives as text.
      transactionDate: '2026-10-29' as unknown as Date,
    } as Transaction;
    const service = new GoalTransactionLinkService(
      { findOne: vi.fn(async () => ({ id: 'goal-1', currency: 'EUR' })) } as never,
      {
        findOne: vi.fn(async () => ({ id: 'c-1', goalId: 'goal-1' })),
        update,
        manager: { getRepository: () => ({ findOne: vi.fn(async () => null) }) },
      } as never,
      { findOne: vi.fn(async () => row) } as never,
      {} as never,
      {} as never,
      {} as never,
    );

    await service.refresh('ws-1', 'tx-1');

    expect(update).toHaveBeenCalledWith(
      { id: 'c-1', workspaceId: 'ws-1' },
      { amount: 40, contributionDate: '2026-10-29' },
    );
  });
});
