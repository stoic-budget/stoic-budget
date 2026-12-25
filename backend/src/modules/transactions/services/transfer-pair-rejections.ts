import { randomUUID } from 'node:crypto';
import type { EntityManager, Repository } from 'typeorm';
import { assertRowsRemovable } from '../../../common/utils/tax-lock.util';
import {
  Transaction,
  TransferPairKind,
  TransferPairSource,
} from '../../../entities/transaction.entity';
import { TransferPairRejection } from '../../../entities/transfer-pair-rejection.entity';
import { deletePromotingCopies } from '../helpers/promote-copies';
import { sendBackBeforeDirectDelete } from '../helpers/rows-deleted-directly';
import { dropTransferFees } from '../helpers/transfer-fee';
import { pairKey } from './transfer-pairing.matcher';

/**
 * The pairs the user unlinked in a workspace, as `pairKey`s. All of them: the
 * table only grows by hand, one row per unlink, so it stays small.
 */
export async function rejectedPairKeys(
  rejections: Repository<TransferPairRejection>,
  workspaceId: string,
): Promise<Set<string>> {
  const rows = await rejections.find({
    where: { workspaceId },
    select: { txLowId: true, txHighId: true },
  });
  return new Set(rows.map(row => pairKey(row.txLowId, row.txHighId)));
}

/**
 * Separates the legs of a pair and remembers that these two do not belong
 * together, in one database transaction. The legs themselves go back to
 * "never paired", so each can still pair automatically with another row.
 * A pair of one (a crypto row that is simply not spending) has no partner to
 * refuse, so that row is marked `rejected` and stays out of automatic runs.
 * A mirror leg (booked by "transfer to account") is deleted instead: without
 * its pair it is money nobody moved.
 */
export async function unlinkAndRemember(
  manager: EntityManager,
  workspaceId: string,
  transferPairId: string,
): Promise<void> {
  await manager.transaction(async em => {
    const legs = await em.find(Transaction, {
      where: { workspaceId, transferPairId },
      select: { id: true, transferPairSource: true, cryptoLeg: true },
    });
    const mirror = legs.find(leg => leg.transferPairSource === TransferPairSource.MIRROR);
    if (mirror) {
      // A mirror on a filed return stays, and so does its pair.
      await assertRowsRemovable(em.getRepository(Transaction), { workspaceId, id: mirror.id });
      // While it is still paired: a receipt approved onto it goes back to Review (#1884).
      await sendBackBeforeDirectDelete(em, workspaceId, [mirror.id]);
    }
    await dropTransferFees(em, workspaceId, [transferPairId]);
    await em.update(
      Transaction,
      { workspaceId, transferPairId },
      {
        transferPairId: null,
        transferPairSource: legs.length === 2 ? null : TransferPairSource.REJECTED,
        transferPairKind: null,
        reimbursementOfId: null,
      },
    );
    if (mirror) {
      await deletePromotingCopies(em.getRepository(Transaction), workspaceId, [mirror.id]);
      return;
    }
    if (legs.length !== 2) return;
    // A crypto move (an exchange withdrawal linked to its arrival, #695) was a
    // pair of one before the link: never spending. It goes back to that.
    for (const move of legs.filter(leg => leg.cryptoLeg === 'move')) {
      await em.update(
        Transaction,
        { workspaceId, id: move.id },
        {
          transferPairId: randomUUID(),
          transferPairSource: TransferPairSource.AUTO,
          transferPairKind: TransferPairKind.TRANSFER,
        },
      );
    }
    const [txLowId, txHighId] = [legs[0].id, legs[1].id].sort();
    await em
      .createQueryBuilder()
      .insert()
      .into(TransferPairRejection)
      .values({ workspaceId, txLowId, txHighId })
      .orIgnore()
      .execute();
  });
}

/** A pair linked by hand is no longer refused. Either order: a restore may have flipped it. */
export async function forgetRejection(
  rejections: Repository<TransferPairRejection>,
  workspaceId: string,
  a: string,
  b: string,
): Promise<void> {
  await rejections.delete([
    { workspaceId, txLowId: a, txHighId: b },
    { workspaceId, txLowId: b, txHighId: a },
  ]);
}
