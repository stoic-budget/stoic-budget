import { ConflictException, NotFoundException } from '@nestjs/common';
import type { EntityManager, EntityMetadata, Repository } from 'typeorm';
import { withoutNullsOnRequired } from '../../../common/effect/without-nulls';
import { appError } from '../../../common/errors/app-error';
import { assertAmountsWithinLimit } from '../../../common/utils/currency-amount-fit.util';
import { roundToCurrency } from '../../../common/utils/money.util';
import type { UpdateTransactionBody } from '../../../contracts';
import { Transaction, TransactionType } from '../../../entities/transaction.entity';
import { recountStatementTotals } from '../../statements/helpers/statement-totals';
import { assertNotConfirmingHeld } from './held-statement';
import { rowCurrency } from './split-guards';

const AMOUNT_KEYS = ['debit', 'credit', 'amount'] as const;

/**
 * Writes an edit onto the row. Null clears a nullable column; on a required one
 * (currency) it can only mean "leave it", and saving it failed NOT NULL with a 500.
 */
export function assignEdit(metadata: EntityMetadata, row: object, edit: object): void {
  Object.assign(row, withoutNullsOnRequired(metadata, edit));
}

/** The figures of a row before an edit, to tell a figure sent back from one that changed. */
type StoredFigures = Partial<
  Pick<
    Transaction,
    'currency' | 'amountForeign' | 'amountForeignCurrency' | (typeof AMOUNT_KEYS)[number]
  >
>;

const sameCode = (left: unknown, right: unknown) =>
  String(left ?? '').toUpperCase() === String(right ?? '').toUpperCase();

/**
 * An amount an edit wrote, in the row's own minor units: a EUR row never
 * stores 12.3456 now that its columns keep four decimals, a KWD row keeps its
 * fils (#1139). A new currency re-rounds every amount (KWD 12.345 → EUR
 * 12.35); otherwise fields the edit left alone stay exactly as stored.
 *
 * A foreign amount that is cleared takes its currency with it; one that is changed keeps the
 * currency it had (null stays unknown) unless the request names one.
 *
 * With `stored` (the row before the edit), a figure sent back unchanged in an unchanged currency is
 * left as stored, past its currency's limit or not: the editor sends every figure back (#1725). A
 * figure that changes, or a new currency, is held to the limit before anything counts it.
 */
// not money: applies the core rounding to the edited fields
export async function roundEditedAmounts(
  manager: EntityManager,
  row: Pick<
    Transaction,
    | 'currency'
    | 'workspaceId'
    | 'amountForeign'
    | 'amountForeignCurrency'
    | (typeof AMOUNT_KEYS)[number]
  >,
  edited: Partial<
    Record<
      (typeof AMOUNT_KEYS)[number] | 'currency' | 'amountForeign' | 'amountForeignCurrency',
      unknown
    >
  >,
  stored?: StoredFigures,
): Promise<void> {
  if (edited.amountForeign === null && edited.amountForeignCurrency === undefined) {
    row.amountForeignCurrency = null;
  }
  const changed = (key: keyof StoredFigures) =>
    !stored || Number(stored[key] ?? Number.NaN) !== Number(row[key] ?? Number.NaN);
  const foreignMoved =
    (edited.amountForeign !== undefined && changed('amountForeign')) ||
    (edited.amountForeignCurrency !== undefined &&
      !sameCode(stored?.amountForeignCurrency, row.amountForeignCurrency));
  if (foreignMoved) {
    assertAmountsWithinLimit([row.amountForeign], row.amountForeignCurrency, 'amountForeign');
  }
  const newCurrency =
    edited.currency !== undefined && (!stored || !sameCode(stored.currency, row.currency));
  // A row with no code of its own is in the workspace's currency, as the server counts it.
  const currency = await rowCurrency(manager, row);
  for (const key of AMOUNT_KEYS) {
    const value = row[key];
    const touched = newCurrency || (edited[key] !== undefined && changed(key));
    if (touched && value !== null && value !== undefined) {
      // In the row's own currency, before tax counts it in minor units (#1725).
      assertAmountsWithinLimit([value], currency, key);
      row[key] = roundToCurrency(Number(value), currency);
    }
  }
}

type EditedRow = Pick<
  Transaction,
  'id' | 'workspaceId' | 'amount' | 'currency' | 'transactionType' | 'reimbursementOfId'
>;

/**
 * Puts an edit on the row: writes it (`assignEdit`) and rounds the amounts it touched. An edit
 * that confirms a waiting row of a statement held for a check is refused (`assertNotConfirmingHeld`).
 */
export async function applyEdit(
  repository: Repository<Transaction>,
  row: Transaction,
  edit: Parameters<typeof roundEditedAmounts>[2] & { isVerified?: boolean | null },
): Promise<void> {
  await assertNotConfirmingHeld(repository.manager, row, edit);
  const { currency, amountForeign, amountForeignCurrency, debit, credit, amount } = row;
  const stored = { currency, amountForeign, amountForeignCurrency, debit, credit, amount };
  assignEdit(repository.metadata, row, edit);
  await roundEditedAmounts(repository.manager, row, edit, stored);
}

/** An edit of debit or credit sets the amount and the type; a foreign amount and rate set the amount. */
export function deriveEditedAmount(
  row: Pick<Transaction, 'debit' | 'credit'>,
  edit: Pick<
    UpdateTransactionBody,
    'debit' | 'credit' | 'amount' | 'amountForeign' | 'exchangeRate' | 'transactionType'
  >,
): void {
  if (edit.debit !== undefined || edit.credit !== undefined) {
    const debit = edit.debit !== undefined ? edit.debit : row.debit;
    const credit = edit.credit !== undefined ? edit.credit : row.credit;
    edit.amount = debit || credit || 0;
    if (debit && debit > 0) {
      edit.transactionType = TransactionType.EXPENSE;
    } else if (credit && credit > 0) {
      edit.transactionType = TransactionType.INCOME;
    }
  } else if (
    edit.amountForeign !== undefined &&
    edit.exchangeRate !== undefined &&
    edit.amount === undefined
  ) {
    edit.amount = Number(edit.amountForeign) * Number(edit.exchangeRate);
  }
}

/** What `link` and `unlink` write on a row; an edit never sets them. */
const LINK_KEYS = [
  'reimbursementOfId',
  'transferPairId',
  'transferPairSource',
  'transferPairKind',
] as const;
const CATEGORY_KEYS = ['categoryId', 'categorySource', 'categoryReason'] as const;

/**
 * Saves an edited row under a lock on it, after `assertRepaymentLinkKept`.
 * Linking locks the expense and the repayment too, so an amount edit and a
 * link made at the same moment wait for each other. The row is read again
 * under the lock: a link or unlink that committed after the edit read it is
 * kept (with the category it filed, unless the edit picks one), and the check
 * sees it. `before` is brought up to the row as locked, since the caller writes it
 * to the history. A changed amount recounts the row's statement in the same transaction.
 */
export function saveEdit(
  repository: Repository<Transaction>,
  row: Transaction,
  before: EditedRow &
    Pick<Transaction, (typeof LINK_KEYS)[number] | (typeof CATEGORY_KEYS)[number]>,
): Promise<Transaction> {
  return repository.manager.transaction(async manager => {
    const rows = manager.getRepository(Transaction);
    const current = await rows.findOne({
      where: { id: row.id, workspaceId: row.workspaceId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!current) {
      throw new NotFoundException(appError('TRANSACTION_NOT_FOUND'));
    }
    if (LINK_KEYS.some(key => current[key] !== before[key])) {
      const picked = row.categoryId !== before.categoryId;
      for (const key of LINK_KEYS) Object.assign(row, { [key]: current[key] });
      if (!picked) {
        for (const key of CATEGORY_KEYS) Object.assign(row, { [key]: current[key] });
        // A loaded relation wins over the id on save.
        row.category = undefined as unknown as Transaction['category'];
      }
      // The caller's snapshot is the history entry's "before": it starts from the
      // linked row, so the entry shows only what the edit changed and its undo
      // does not take the link's category back.
      for (const key of [...LINK_KEYS, ...CATEGORY_KEYS]) {
        Object.assign(before, { [key]: current[key] });
      }
      (before as Partial<Transaction>).category = undefined;
    }
    await assertRepaymentLinkKept(
      manager,
      { ...before, reimbursementOfId: current.reimbursementOfId },
      row,
    );
    const saved = await rows.save(row);
    // The statement's stored totals follow the row's new amount or type, locked after
    // the row as every writer of a statement's rows does (#1722). An edit that left
    // both sides alone (a category, a note) cannot move them.
    const moved = (['debit', 'credit'] as const).some(
      side => Number(current[side] ?? 0) !== Number(saved[side] ?? 0),
    );
    if (moved) await recountStatementTotals(manager, row.workspaceId, [row.statementId]);
    return saved;
  });
}

/**
 * While money paid back is linked to an expense, neither row changes its amount,
 * currency or type: the expense would end up paid back by more than it cost, and
 * count as negative spending. Unlinking first is the way, as for a split. An
 * amount is compared in the row's minor units, so resending a stored 12.3456
 * that rounds to 12.35 is no change.
 */
export async function assertRepaymentLinkKept(
  manager: EntityManager,
  before: EditedRow,
  after: Pick<Transaction, 'amount' | 'currency' | 'transactionType' | 'workspaceId'>,
): Promise<void> {
  const changed =
    before.transactionType !== after.transactionType ||
    (before.currency !== after.currency &&
      (await rowCurrency(manager, before)) !== (await rowCurrency(manager, after))) ||
    (await amountChanged(manager, before, after));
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

async function amountChanged(
  manager: EntityManager,
  before: Pick<Transaction, 'amount'>,
  after: Pick<Transaction, 'amount' | 'currency' | 'workspaceId'>,
): Promise<boolean> {
  const was = Math.abs(Number(before.amount ?? 0));
  const now = Math.abs(Number(after.amount ?? 0));
  if (was === now) return false;
  const currency = await rowCurrency(manager, after);
  return roundToCurrency(was, currency) !== roundToCurrency(now, currency);
}
