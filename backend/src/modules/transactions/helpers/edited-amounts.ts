import { ConflictException } from '@nestjs/common';
import type { EntityManager, EntityMetadata, Repository } from 'typeorm';
import { withoutNullsOnRequired } from '../../../common/effect/without-nulls';
import { appError } from '../../../common/errors/app-error';
import { roundToCurrency } from '../../../common/utils/money.util';
import { Transaction } from '../../../entities/transaction.entity';
import { rowCurrency } from './split-guards';

const AMOUNT_KEYS = ['debit', 'credit', 'amount'] as const;

/**
 * Writes an edit onto the row. Null clears a nullable column; on a required one
 * (currency) it can only mean "leave it", and saving it failed NOT NULL with a 500.
 */
export function assignEdit(metadata: EntityMetadata, row: object, edit: object): void {
  Object.assign(row, withoutNullsOnRequired(metadata, edit));
}

/**
 * An amount an edit wrote, in the row's own minor units: a EUR row never
 * stores 12.3456 now that its columns keep four decimals, a KWD row keeps its
 * fils (#1139). A new currency re-rounds every amount (KWD 12.345 → EUR
 * 12.35); otherwise fields the edit left alone stay exactly as stored.
 *
 * A foreign amount that is cleared takes its currency with it; one that is changed keeps the
 * currency it had (null stays unknown) unless the request names one.
 */
// not money: applies the core rounding to the edited fields
export async function roundEditedAmounts(
  manager: EntityManager,
  row: Pick<
    Transaction,
    'currency' | 'workspaceId' | 'amountForeignCurrency' | (typeof AMOUNT_KEYS)[number]
  >,
  edited: Partial<
    Record<
      (typeof AMOUNT_KEYS)[number] | 'currency' | 'amountForeign' | 'amountForeignCurrency',
      unknown
    >
  >,
): Promise<void> {
  if (edited.amountForeign === null && edited.amountForeignCurrency === undefined) {
    row.amountForeignCurrency = null;
  }
  // A row with no code of its own is in the workspace's currency, as the server counts it.
  const currency = await rowCurrency(manager, row);
  for (const key of AMOUNT_KEYS) {
    const value = row[key];
    const touched = edited[key] !== undefined || edited.currency !== undefined;
    if (touched && value !== null && value !== undefined) {
      row[key] = roundToCurrency(Number(value), currency);
    }
  }
}

type EditedRow = Pick<
  Transaction,
  'id' | 'workspaceId' | 'amount' | 'currency' | 'transactionType' | 'reimbursementOfId'
>;

/**
 * Puts an edit on the row: writes it (`assignEdit`), rounds the amounts it
 * touched and refuses one a repayment link cannot take (`assertRepaymentLinkKept`).
 */
export async function applyEdit(
  repository: Repository<Transaction>,
  row: Transaction,
  edit: Parameters<typeof roundEditedAmounts>[2],
  before: EditedRow,
): Promise<void> {
  assignEdit(repository.metadata, row, edit);
  await roundEditedAmounts(repository.manager, row, edit);
  await assertRepaymentLinkKept(repository.manager, before, row);
}

/**
 * While money paid back is linked to an expense, neither row changes its amount,
 * currency or type: the expense would end up paid back by more than it cost, and
 * count as negative spending. Unlinking first is the way, as for a split.
 */
export async function assertRepaymentLinkKept(
  manager: EntityManager,
  before: EditedRow,
  after: Pick<Transaction, 'amount' | 'currency' | 'transactionType' | 'workspaceId'>,
): Promise<void> {
  const changed =
    Number(before.amount ?? 0) !== Number(after.amount ?? 0) ||
    before.transactionType !== after.transactionType ||
    (before.currency !== after.currency &&
      (await rowCurrency(manager, before)) !== (await rowCurrency(manager, after)));
  if (!changed) return;
  const linked =
    Boolean(before.reimbursementOfId) ||
    (await manager
      .getRepository(Transaction)
      .exists({ where: { workspaceId: before.workspaceId, reimbursementOfId: before.id } }));
  if (linked) {
    throw new ConflictException(appError('TRANSACTION_REIMBURSEMENT_LINKED_EDIT'));
  }
}
