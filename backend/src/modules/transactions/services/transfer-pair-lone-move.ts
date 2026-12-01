import { ConflictException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import {
  type Transaction,
  TransferPairKind,
  type TransferPairSource,
} from '../../../entities/transaction.entity';
import { assertFreeLeg } from './transfer-pair-writer';

/**
 * A crypto move in a pair of one: an exchange's withdrawal or deposit, which
 * the export books as paired with itself so it is never spending (#695). Its
 * other side, the transfer on the chain, joins that pair rather than starting a
 * new one, by auto-linking (`pairExchangeMoves`) or by hand (`link`).
 * For a query over `transactions` aliased `t`.
 */
export const LONE_MOVE_WHERE = `(t.crypto_leg = 'move' AND t.transfer_pair_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM transactions other WHERE other.workspace_id = t.workspace_id
                    AND other.transfer_pair_id = t.transfer_pair_id AND other.id <> t.id))`;

/**
 * Puts `rowId` into the lone move's pair `pairId`. Lands only if the row is
 * still free and the pair still holds the move alone, so two runs cannot make
 * a pair of three. Returns whether it landed.
 */
export async function joinLoneMove(
  repo: Repository<Transaction>,
  workspaceId: string,
  pairId: string,
  rowId: string,
  source: TransferPairSource,
): Promise<boolean> {
  const [, affected] = await repo.query(
    `UPDATE transactions
        SET transfer_pair_id = $1, transfer_pair_source = $4, transfer_pair_kind = $5
      WHERE id = $2 AND workspace_id = $3 AND transfer_pair_id IS NULL AND split_group_id IS NULL
        AND (SELECT count(*) FROM transactions m
              WHERE m.workspace_id = $3 AND m.transfer_pair_id = $1) = 1
        AND EXISTS (SELECT 1 FROM transactions m
                     WHERE m.workspace_id = $3 AND m.transfer_pair_id = $1 AND m.crypto_leg = 'move')`,
    [pairId, rowId, workspaceId, source, TransferPairKind.TRANSFER],
  );
  return Number(affected) === 1;
}

/**
 * The manual link when one leg is a crypto move: the other leg joins the move's
 * pair. Null when neither leg is a paired move, and the ordinary link applies.
 * A move already in a real two-row pair is refused as any paired row is.
 */
export async function linkToLoneMove(
  repo: Repository<Transaction>,
  workspaceId: string,
  a: Transaction,
  b: Transaction,
  source: TransferPairSource,
): Promise<string | null> {
  const move = [a, b].find(row => row.cryptoLeg === 'move' && row.transferPairId);
  if (!move) {
    return null;
  }
  const other = move === a ? b : a;
  // Every other guard still holds for the move; only its own pair is allowed.
  assertFreeLeg({ ...move, transferPairId: null } as Transaction);
  assertFreeLeg(other);
  if (!(await joinLoneMove(repo, workspaceId, move.transferPairId as string, other.id, source))) {
    throw new ConflictException(appError('TRANSACTION_LEG_TRANSFERRED', { id: move.id }));
  }
  return move.transferPairId;
}
