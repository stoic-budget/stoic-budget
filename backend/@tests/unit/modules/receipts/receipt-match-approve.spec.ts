import type { Receipt } from '@/entities/receipt.entity';
import { ReceiptMatchService } from '@/modules/receipts/services/receipt-match.service';

const AMOUNT = 64;

function serviceWith(getMany: () => Promise<unknown[]>) {
  const query: Record<string, ReturnType<typeof vi.fn>> = {};
  for (const name of ['leftJoin', 'where', 'andWhere']) {
    query[name] = vi.fn().mockReturnValue(query);
  }
  query.getMany = vi.fn(getMany);
  const transactions = {
    createQueryBuilder: vi.fn().mockReturnValue(query),
    // Who may read the matched rows, and the uploader's membership: none here.
    find: vi.fn(async () => getMany()),
    manager: { getRepository: () => ({ findOne: async () => null }) },
  };
  return { service: new ReceiptMatchService(transactions as never, {} as never), query };
}

const row = {
  id: 'bank-row',
  amount: AMOUNT,
  transactionDate: new Date('2026-07-04'),
  currency: 'USD',
  counterpartyName: 'ACME Store',
  vendorNormalized: null,
  transactionType: 'expense',
};

function receipt(): Receipt {
  return {
    id: 'receipt-1',
    workspaceId: 'workspace-1',
    statementId: null,
    metadata: null,
    parsedData: {
      amount: AMOUNT,
      currency: 'USD',
      date: '2026-07-04',
      vendor: 'ACME Store',
      transactionType: 'expense',
    },
  } as unknown as Receipt;
}

/** The rows the lookup finds, and what `find` says about who may read them. */
const privateRow = { ...row, isPrivate: true, ownerMemberId: 'member-2' };

describe('ReceiptMatchService.suggestForApprove', () => {
  it('stores the match it works out for the approving member', async () => {
    const { service } = serviceWith(async () => [row]);
    const approving = receipt();

    const { asked, withheld } = await service.suggestForApprove(approving, 'member-1');

    expect(withheld).toBe(false);
    expect(asked).toBe(approving);
    expect(approving.metadata?.transactionMatch?.transactionIds).toEqual(['bank-row']);
  });

  it("offers no row of another member's private ones, and says one could be the purchase", async () => {
    const { service } = serviceWith(async () => [privateRow]);
    const approving = receipt();

    const { withheld } = await service.suggestForApprove(approving, 'member-1');

    expect(withheld).toBe(true);
    expect(approving.metadata?.transactionMatch).toBeNull();
  });

  it("keeps a private row the uploader cannot read off the stored receipt", async () => {
    const { service } = serviceWith(async () => [privateRow]);
    const approving = receipt();

    const { asked } = await service.suggestForApprove(approving, 'member-2');

    expect(asked.metadata?.transactionMatch?.transactionIds).toEqual(['bank-row']);
    expect(approving.metadata).toBeNull();
  });

  it('lets a failed lookup fail the approve, where suggest only logs it', async () => {
    const failing = () => Promise.reject(new Error('current transaction is aborted'));

    await expect(serviceWith(failing).service.suggestForApprove(receipt(), null)).rejects.toThrow(
      'current transaction is aborted',
    );
    const quiet = receipt();
    expect(await serviceWith(failing).service.suggest(quiet)).toBeNull();
    expect(quiet.metadata?.transactionMatch).toBeNull();
  });
});
