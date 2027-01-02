import type { Repository } from 'typeorm';
import { roundToScale } from '../../common/utils/money.util';
import { type Payable, PayableStatus } from '../../entities/payable.entity';
import type { PayablesService } from '../payables/payables.service';
import { type BankRow, matchOpenItems, type OpenItem, refusalKey } from './reconciliation.util';

/** Bills the reconciliation still matches bank rows against, a partly paid one too. */
export const OPEN_STATUSES = [
  PayableStatus.TO_PAY,
  PayableStatus.SCHEDULED,
  PayableStatus.OVERDUE,
  PayableStatus.PARTIALLY_PAID,
];

/**
 * Settles a bill with the bank row the reconciliation matched. A partly paid
 * bill already carries its first payment's row, so the matched row pays the
 * rest as another payment; any other bill is marked paid by the row.
 */
export async function settleWithRow(
  payables: Repository<Payable>,
  payablesService: PayablesService,
  target: { payableId: string; workspaceId: string; userId: string; transactionId: string },
): Promise<Payable> {
  const { payableId, workspaceId, userId, transactionId } = target;
  const payable = await payables.findOne({ where: { id: payableId, workspaceId } });
  const paid = Number(payable?.paidAmount ?? 0);
  const left = payable ? Number(payable.amount) - paid : 0;
  if (paid > 0 && left > 0) {
    return payablesService.addPayment(payableId, workspaceId, userId, {
      amount: roundToScale(left),
      linkedTransactionId: transactionId,
    });
  }
  return payablesService.markAsPaid(payableId, workspaceId, userId, {
    linkedTransactionId: transactionId,
  });
}

/** Matches open items to bank rows, never pairing a bill with a row refused for it. */
export async function matchUnrefused(
  payables: Repository<Payable>,
  workspaceId: string,
  items: OpenItem[],
  rows: BankRow[],
) {
  return matchOpenItems(items, rows, await refusedPairs(payables, workspaceId));
}

/** The bank rows refused as a bill's payment ("not this payment"), as `refusalKey`s. */
async function refusedPairs(
  payables: Repository<Payable>,
  workspaceId: string,
): Promise<Set<string>> {
  const rows: Array<{ payable_id: string; transaction_id: string }> = await payables.query(
    'SELECT payable_id, transaction_id FROM payable_match_rejections WHERE workspace_id = $1',
    [workspaceId],
  );
  return new Set(rows.map(row => refusalKey(row.payable_id, row.transaction_id)));
}
