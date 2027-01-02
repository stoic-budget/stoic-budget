import { describe, expect, it, vi } from 'vitest';
import { StatementStatus } from '../../../../src/entities/statement.entity';
import { statementRowsToApprove } from '../../../../src/modules/review-inbox/statement-rows-to-approve';

const groceries = { id: 'cat-1', name: 'Groceries' };
const fallback = { id: 'cat-0', name: 'Uncategorized' };
const scope = { workspaceId: 'ws-1', viewerMemberId: 'member-1' };

describe('statementRowsToApprove', () => {
  it('confirms a transfer without a category; a spending row without one stays', async () => {
    const rows = [
      { id: 'filed', categoryId: groceries.id, transferPairId: null, category: groceries },
      { id: 'repayment', categoryId: null, transferPairId: 'pair-1', category: null },
      { id: 'unfiled', categoryId: null, transferPairId: null, category: null },
      { id: 'fallback', categoryId: fallback.id, transferPairId: null, category: fallback },
    ];
    const find = vi.fn(async () => rows);

    const result = await statementRowsToApprove({ find } as any, scope, {
      id: 'stmt-1',
      status: StatementStatus.COMPLETED,
    });

    expect(result).toEqual({ ready: ['filed', 'repayment'], uncategorized: 2, held: 0 });
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ workspaceId: 'ws-1', statementId: 'stmt-1' }),
      }),
    );
  });

  it('confirms nothing of a statement held as possibly misread, and counts its rows as held', async () => {
    const rows = [
      { id: 'filed', categoryId: groceries.id, transferPairId: null, category: groceries },
      { id: 'unfiled', categoryId: null, transferPairId: null, category: null },
    ];
    const find = vi.fn(async () => rows);

    const result = await statementRowsToApprove({ find } as any, scope, {
      id: 'stmt-1',
      status: StatementStatus.NEEDS_REVIEW,
    });

    expect(result).toEqual({ ready: [], uncategorized: 0, held: 2 });
  });

  it('leaves another member’s private row out of held: it is theirs to confirm', async () => {
    const rows = [
      { id: 'shared', categoryId: groceries.id, transferPairId: null, category: groceries },
      {
        id: 'theirs',
        categoryId: groceries.id,
        transferPairId: null,
        category: groceries,
        isPrivate: true,
        ownerMemberId: 'member-2',
      },
    ];
    const find = vi.fn(async () => rows);

    const result = await statementRowsToApprove({ find } as any, scope, {
      id: 'stmt-1',
      status: StatementStatus.NEEDS_REVIEW,
    });

    expect(result).toEqual({ ready: [], uncategorized: 0, held: 1 });
  });
});
