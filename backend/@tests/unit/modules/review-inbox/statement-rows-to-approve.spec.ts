import { describe, expect, it, vi } from 'vitest';
import { statementRowsToApprove } from '../../../../src/modules/review-inbox/statement-rows-to-approve';

const groceries = { id: 'cat-1', name: 'Groceries' };
const fallback = { id: 'cat-0', name: 'Uncategorized' };

describe('statementRowsToApprove', () => {
  it('confirms a transfer without a category; a spending row without one stays', async () => {
    const rows = [
      { id: 'filed', categoryId: groceries.id, transferPairId: null, category: groceries },
      { id: 'repayment', categoryId: null, transferPairId: 'pair-1', category: null },
      { id: 'unfiled', categoryId: null, transferPairId: null, category: null },
      { id: 'fallback', categoryId: fallback.id, transferPairId: null, category: fallback },
    ];
    const find = vi.fn(async () => rows);

    const result = await statementRowsToApprove({ find } as any, 'ws-1', 'stmt-1');

    expect(result).toEqual({ ready: ['filed', 'repayment'], uncategorized: 2 });
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ workspaceId: 'ws-1', statementId: 'stmt-1' }),
      }),
    );
  });
});
