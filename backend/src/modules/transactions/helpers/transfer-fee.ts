import type { EntityManager } from 'typeorm';
import { roundToCurrency } from '../../../common/utils/money.util';
import { Category } from '../../../entities/category.entity';
import { Transaction, TransactionType } from '../../../entities/transaction.entity';
import { absAmount } from '../services/transfer-pairing.matcher';
import { deletePromotingCopies } from './promote-copies';
import { sendReceiptsBackToReview } from './receipts-on-deleted-rows';
import { lockForDirectDelete } from './rows-deleted-directly';

/** A fee over this share of the sent amount is not a fee: those two rows are not one transfer. */
export const TRANSFER_FEE_MAX_SHARE = 0.05;

/**
 * What a transfer lost on the way: sent minus received, in one currency, when
 * it is positive and small. Null otherwise: another currency (the day-rate rule
 * decides those amounts), nothing lost, or more received than sent.
 */
export function feeBetween(
  outgoing: Pick<Transaction, 'amount' | 'debit' | 'credit' | 'currency'>,
  incoming: Pick<Transaction, 'amount' | 'debit' | 'credit' | 'currency'>,
): number | null {
  if ((outgoing.currency || '').toUpperCase() !== (incoming.currency || '').toUpperCase()) {
    return null;
  }
  const sent = absAmount(outgoing as never);
  const fee = roundToCurrency(sent - absAmount(incoming as never), outgoing.currency);
  return fee > 0 && fee <= sent * TRANSFER_FEE_MAX_SHARE ? fee : null;
}

/**
 * Deletes the fees booked beside these transfers; call before their legs are
 * separated. A receipt approved onto one of the fees goes back to Review first
 * (#1884), as on any row deleted: the foreign key would leave it "Approved" on
 * nothing. The fees' receipts and then the fees are locked before that, so an
 * approve attaching to a fee meanwhile is waited for and seen. A caller that
 * holds row locks already took those receipts first (`lockReceiptsForDelete`),
 * so this never waits on an approve in a circle.
 */
export async function dropTransferFees(
  manager: EntityManager,
  workspaceId: string,
  transferPairIds: string[],
): Promise<void> {
  if (transferPairIds.length === 0) return;
  const fees: Array<{ id: string }> = await manager.query(
    `SELECT id FROM transactions
      WHERE workspace_id = $1
        AND transfer_fee_of_id IN (SELECT id FROM transactions
                                    WHERE workspace_id = $1 AND transfer_pair_id = ANY($2::uuid[]))
      ORDER BY id`,
    [workspaceId, transferPairIds],
  );
  if (fees.length === 0) return;
  const ids = fees.map(fee => fee.id);
  await lockForDirectDelete(manager, workspaceId, ids);
  await sendReceiptsBackToReview(manager, workspaceId, ids);
  await deletePromotingCopies(manager.getRepository(Transaction), workspaceId, ids);
}

/**
 * Books the fee of a pair once: spending in the "fees" category, on the day the money left,
 * tied to the sent leg, touching no account (the two legs already hold it). Answers the fee,
 * or null when the legs do not differ by a small amount in one currency.
 */
export async function bookTransferFee(
  manager: EntityManager,
  workspaceId: string,
  transferPairId: string,
): Promise<number | null> {
  const legs = await manager.find(Transaction, { where: { workspaceId, transferPairId } });
  const outgoing = legs.find(leg => leg.transactionType === TransactionType.EXPENSE);
  const incoming = legs.find(leg => leg.transactionType === TransactionType.INCOME);
  const fee = outgoing && incoming ? feeBetween(outgoing, incoming) : null;
  if (!(outgoing && incoming) || fee === null) return null;
  const booked = await manager.count(Transaction, {
    where: { workspaceId, transferFeeOfId: outgoing.id },
  });
  if (booked > 0) return fee;
  const category = await manager.findOne(Category, { where: { workspaceId, systemKey: 'fees' } });
  await manager.save(
    manager.create(Transaction, {
      workspaceId,
      transferFeeOfId: outgoing.id,
      categoryId: category?.id ?? null,
      ownerMemberId: outgoing.ownerMemberId,
      isPrivate: outgoing.isPrivate,
      transactionDate: outgoing.transactionDate,
      transactionType: TransactionType.EXPENSE,
      amount: fee,
      debit: fee,
      credit: null,
      currency: outgoing.currency,
      counterpartyName: outgoing.counterpartyName,
      paymentPurpose: '',
      isVerified: outgoing.isVerified && incoming.isVerified,
    }),
  );
  return fee;
}
