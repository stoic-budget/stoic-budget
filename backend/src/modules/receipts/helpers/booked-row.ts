import type { EventEmitter2 } from '@nestjs/event-emitter';
import type { QueryDeepPartialEntity, Repository } from 'typeorm';
import { roundToScale } from '../../../common/utils/money.util';
import { Transaction, TransactionType } from '../../../entities/transaction.entity';
import type { TransactionsPostedEvent } from '../../notifications/events/notification-events';
import { assertRepaymentLinkKept } from '../../transactions/helpers/edited-amounts';
import { bookedRowUpdate } from '../booked-row-update';

/** A row's money changed through `update()`, which no subscriber sees (#609). */
export const TRANSACTIONS_MONEY_CHANGED = 'transactions.money-changed';

/**
 * Writes a receipt's edits onto the row it booked (a split: what its parts
 * share, `bookedRowUpdate`) and says so: `update()` reaches no subscriber, so
 * what follows a row's money (a goal contribution) is told here. A row money
 * was paid back for keeps its amount, currency and type, as in any other edit.
 */
export async function updateBookedRow(
  transactions: Repository<Transaction>,
  events: EventEmitter2,
  target: Pick<Transaction, 'id' | 'splitGroupId'>,
  workspaceId: string,
  values: QueryDeepPartialEntity<Transaction>,
): Promise<void> {
  const { where, set } = bookedRowUpdate(target, workspaceId, values);
  // Under a lock, as an edit in the app: a link made meanwhile is seen.
  await transactions.manager.transaction(async manager => {
    const rows = manager.getRepository(Transaction);
    const before = await rows.findOne({
      where: { id: target.id, workspaceId },
      select: {
        id: true,
        workspaceId: true,
        amount: true,
        currency: true,
        transactionType: true,
        reimbursementOfId: true,
      },
      lock: { mode: 'pessimistic_write' },
    });
    if (before) {
      const edited = set as Partial<Pick<Transaction, 'amount' | 'currency' | 'transactionType'>>;
      await assertRepaymentLinkKept(manager, before, {
        workspaceId,
        amount: edited.amount ?? before.amount,
        currency: edited.currency ?? before.currency,
        transactionType: edited.transactionType ?? before.transactionType,
      });
    }
    await rows.update(where, set);
  });
  events.emit(TRANSACTIONS_MONEY_CHANGED, {
    workspaceId,
    transactionIds: [target.id],
  } satisfies TransactionsPostedEvent);
}

/**
 * The receipt's fields for its scan's transaction. The transaction keeps its
 * statement, and a field the receipt lacks keeps its value: no amount parsed,
 * or no date (the builder would fall back to today).
 */
export function scanTransactionUpdate(
  fields: Partial<Transaction>,
  hasDate: boolean,
): QueryDeepPartialEntity<Transaction> {
  const { statementId: _statementId, workspaceId: _workspaceId, transactionDate, ...rest } = fields;
  const update: QueryDeepPartialEntity<Transaction> = Object.fromEntries(
    Object.entries(rest).filter(([, value]) => value !== null && value !== undefined),
  );
  if (hasDate) {
    update.transactionDate = transactionDate;
  }
  return withLedgerSides(update as Partial<Transaction>) as QueryDeepPartialEntity<Transaction>;
}

/**
 * A booked row carries its amount on the side it moves: debit for spending,
 * credit for income. Every income and spending figure sums those two, so a row
 * with only an amount would count as nothing. A parse may hand the amount over
 * as text; it is a number by the time it is stored.
 */
export function withLedgerSides<T extends Partial<Transaction>>(fields: T): T {
  if (fields.amount === null || fields.amount === undefined) {
    return fields;
  }
  const amount = roundToScale(Math.abs(Number(fields.amount)), fields.currency);
  if (!Number.isFinite(amount)) {
    return fields;
  }
  const isExpense = fields.transactionType !== TransactionType.INCOME;
  return {
    ...fields,
    amount,
    debit: isExpense ? amount : null,
    credit: isExpense ? null : amount,
  };
}
