import type { Receipt } from '@/entities/receipt.entity';
import { ReceiptMatchService } from '@/modules/receipts/services/receipt-match.service';

const AMOUNT = 64;

function serviceWith(getMany: () => Promise<unknown[]>) {
  const query: Record<string, ReturnType<typeof vi.fn>> = {};
  for (const name of ['leftJoin', 'where', 'andWhere']) {
    query[name] = vi.fn().mockReturnValue(query);
  }
  query.getMany = vi.fn(getMany);
  const transactions = { createQueryBuilder: vi.fn().mockReturnValue(query) };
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

describe('ReceiptMatchService.suggestForApprove', () => {
  it('asks only for the rows the approving member may read, and stores the match', async () => {
    const { service, query } = serviceWith(async () => [row]);
    const approving = receipt();

    const match = await service.suggestForApprove(approving, 'member-1');

    expect(match?.transactionIds).toEqual(['bank-row']);
    expect(approving.metadata?.transactionMatch?.transactionIds).toEqual(['bank-row']);
    expect(query.andWhere).toHaveBeenCalledWith(
      '(t.is_private = false OR t.owner_member_id = :readableBy)',
      { readableBy: 'member-1' },
    );
  });

  it('with no member, asks for no private row at all', async () => {
    const { service, query } = serviceWith(async () => []);

    expect(await service.suggestForApprove(receipt(), null)).toBeNull();
    expect(query.andWhere).toHaveBeenCalledWith(expect.stringContaining('is_private = false'), {
      readableBy: null,
    });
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

  it('suggest outside an approve keeps every row in reach', async () => {
    const { service, query } = serviceWith(async () => [row]);

    await service.suggest(receipt());

    for (const [clause] of query.andWhere.mock.calls) {
      expect(String(clause)).not.toContain('is_private');
    }
  });
});
