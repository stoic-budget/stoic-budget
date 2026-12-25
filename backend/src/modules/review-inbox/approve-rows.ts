import type { EventEmitter2 } from '@nestjs/event-emitter';
import type { Repository } from 'typeorm';
import type { Receipt } from '../../entities/receipt.entity';
import { type HeldStatement, heldRows, joinHeld } from '../transactions/helpers/held-statement';
import type { TransactionsService } from '../transactions/transactions.service';
import { afterApproval } from './after-approval';

/**
 * Marks the rows reviewed, with a category when one is given. Goes through
 * the ordinary update so the pick is recorded as manual, learned from, and
 * audited like any other edit. Another member's private row is theirs to
 * confirm: the update skips it.
 *
 * A row of a statement held for a check is not confirmed (`heldRows`): it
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
): Promise<{
  approved: number;
  held: number;
  heldStatements: HeldStatement[];
  heldStatementsWithheld: number;
}> {
  const { workspaceId, userId, viewerMemberId } = scope;
  const reviewHeld = await heldRows(deps.receipts.manager, workspaceId, ids, viewerMemberId);
  const held = reviewHeld.ids;
  const pick = categoryId ? { categoryId } : {};
  const items = ids.flatMap(id => {
    if (!held.has(id)) return [{ id, updates: { isVerified: true, ...pick } }];
    return categoryId ? [{ id, updates: pick }] : [];
  });
  const edited = await deps.transactions.bulkUpdateRows(workspaceId, userId, items, viewerMemberId);
  const confirmed = { ...edited, updated: edited.updated.filter(row => !held.has(row.id)) };
  // A scan settled onto a bank row of a held statement leaves that row waiting too.
  const settled = await afterApproval(deps.receipts, deps.events, scope, confirmed);
  const all = joinHeld(reviewHeld, settled);
  return {
    approved: confirmed.updated.length,
    held: all.ids.size,
    heldStatements: all.statements,
    heldStatementsWithheld: all.withheld.size,
  };
}
