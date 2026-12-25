import type { EventEmitter2 } from '@nestjs/event-emitter';
import type { Repository } from 'typeorm';
import type { Receipt } from '../../entities/receipt.entity';
import { heldRowIds } from '../transactions/helpers/held-statement';
import type { TransactionsService } from '../transactions/transactions.service';
import { afterApproval } from './after-approval';

/**
 * Marks the rows reviewed, with a category when one is given. Goes through
 * the ordinary update so the pick is recorded as manual, learned from, and
 * audited like any other edit. Another member's private row is theirs to
 * confirm: the update skips it.
 *
 * A row of a statement held for a check is not confirmed (`heldRowIds`): it
 * keeps the category picked, stays in Review, and is counted in `held` so the
 * answer can say why.
 */
export async function approveRows(
  deps: {
    transactions: TransactionsService;
    receipts: Repository<Receipt>;
    events?: EventEmitter2;
  },
  scope: { workspaceId: string; userId: string; viewerMemberId: string | null },
  ids: string[],
  categoryId?: string,
): Promise<{ approved: number; held: number }> {
  const { workspaceId, userId, viewerMemberId } = scope;
  const held = await heldRowIds(deps.receipts.manager, workspaceId, ids);
  const pick = categoryId ? { categoryId } : {};
  const items = ids.flatMap(id => {
    if (!held.has(id)) return [{ id, updates: { isVerified: true, ...pick } }];
    return categoryId ? [{ id, updates: pick }] : [];
  });
  const edited = await deps.transactions.bulkUpdateRows(workspaceId, userId, items, viewerMemberId);
  const confirmed = { ...edited, updated: edited.updated.filter(row => !held.has(row.id)) };
  await afterApproval(deps.receipts, deps.events, workspaceId, confirmed);
  return { approved: confirmed.updated.length, held: held.size };
}
