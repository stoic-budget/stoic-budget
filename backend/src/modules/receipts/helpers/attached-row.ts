import { ConflictException } from '@nestjs/common';
import { type EntityManager, In } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import { currencyOrOwn } from '../../../common/utils/currency.util';
import { roundToCurrency } from '../../../common/utils/money.util';
import { taxLockedConflict } from '../../../common/utils/tax-lock.util';
import { formatDay } from '../../../contracts/money/day';
import type { Receipt } from '../../../entities/receipt.entity';
import { Statement } from '../../../entities/statement.entity';
import { Transaction, TransactionType } from '../../../entities/transaction.entity';
import { rowCurrency } from '../../transactions/helpers/split-guards';
import type { ReceiptWithCategory } from './attach-receipt-categories';

/**
 * Whether the receipt booked this row itself rather than being attached to an
 * existing one. `createdTransaction` says so for receipts approved since the
 * app kept it: true is the row approval created; false is a row that existed
 * (a bank row, a payable's cash payment, a goal purchase), except the row on
 * the receipt's own scan statement, which confirming the scan also marks false.
 * For older receipts (null) a row with no statement, wallet or crypto wallet
 * counts as the receipt's own.
 */
export async function isBookedByReceipt(
  manager: EntityManager,
  receipt: Receipt,
  target: Transaction,
  workspaceId: string,
): Promise<boolean> {
  // An account picked for it later (a wallet) does not make it someone else's row.
  if (receipt.createdTransaction && target.id === receipt.transactionId) {
    return true;
  }
  if (target.statementId) {
    if (target.statementId !== receipt.statementId) {
      return false;
    }
    const statement = await manager.getRepository(Statement).findOne({
      where: { id: target.statementId, workspaceId },
      select: { id: true, parsingDetails: true },
    });
    return statement?.parsingDetails?.detectedBy === 'receipt-scan';
  }
  if (receipt.createdTransaction === false && target.id === receipt.transactionId) {
    return false;
  }
  return !(target.walletId || target.cryptoWalletId);
}

/**
 * The row the receipt was attached to without booking it (a bank row, a
 * wallet row), or null: that row holds the date and the money, not the receipt.
 */
export async function attachedRowOf(
  manager: EntityManager,
  receipt: Receipt,
  workspaceId: string,
): Promise<Transaction | null> {
  if (!receipt.transactionId) {
    return null;
  }
  const row = await manager
    .getRepository(Transaction)
    .findOne({ where: { id: receipt.transactionId, workspaceId } });
  if (!row || (await isBookedByReceipt(manager, receipt, row, workspaceId))) {
    return null;
  }
  return row;
}

/** Where a row's money lives, as `unsplit` reads it: amount, else debit, else credit. */
const moneyOf = (row: Pick<Transaction, 'amount' | 'debit' | 'credit'>) =>
  Math.abs(Number(row.amount ?? row.debit ?? row.credit ?? 0));

/**
 * How many charges the receipt's match says paid it, the row being one: only
 * while the receipt's own total, in the row's currency, still equals those
 * charges together to the minor unit. A total corrected since (the scan read
 * €100, the receipt now says €60) is no longer that suggestion.
 */
async function paidInChargesOf(
  manager: EntityManager,
  receipt: Pick<Receipt, 'metadata' | 'parsedData'> | undefined,
  row: Transaction,
  workspaceId: string,
  currency: string,
): Promise<number | null> {
  const match = receipt?.metadata?.transactionMatch;
  const ids = match?.kind === 'multi' ? match.transactionIds : [];
  const total = receipt?.parsedData?.amount;
  if (
    ids.length < 2 ||
    !ids.includes(row.id) ||
    blank(total) ||
    currencyOrOwn(receipt?.parsedData?.currency, currency) !== currency
  ) {
    return null;
  }
  const charges = await manager.getRepository(Transaction).find({
    where: { id: In(ids), workspaceId },
    select: { id: true, amount: true, debit: true, credit: true, currency: true },
  });
  const sameCurrency = charges.every(
    charge => currencyOrOwn(charge.currency, currency) === currency,
  );
  const sum = roundToCurrency(
    charges.reduce((acc, charge) => acc + moneyOf(charge), 0),
    currency,
  );
  return charges.length === ids.length &&
    sameCurrency &&
    sum === roundToCurrency(Number(total), currency)
    ? ids.length
    : null;
}

/**
 * The attached row as the receipt page names it: the row itself, so two
 * receipts on two parts of a split never claim the same money; for a split
 * part the whole charge it is part of, summed in the currency's minor units;
 * whether it is on a filed tax return (its category then stays); and how many
 * charges paid the receipt, when its match says so (`paidInChargesOf`).
 */
export async function attachedRowSummary(
  manager: EntityManager,
  row: Transaction,
  workspaceId: string,
  receipt?: Pick<Receipt, 'metadata' | 'parsedData'>,
) {
  const currency = await rowCurrency(manager, row);
  const parts = row.splitGroupId
    ? await manager.getRepository(Transaction).find({
        where: { splitGroupId: row.splitGroupId, workspaceId },
        select: { id: true, amount: true, debit: true, credit: true, categoryId: true },
      })
    : [];
  return {
    id: row.id,
    statementId: row.statementId,
    transactionDate: day(row.transactionDate),
    amount: roundToCurrency(moneyOf(row), currency),
    currency,
    amountForeign: row.amountForeign == null ? null : Math.abs(Number(row.amountForeign)),
    amountForeignCurrency: row.amountForeignCurrency || null,
    transactionType: row.transactionType === TransactionType.INCOME ? 'income' : 'expense',
    counterpartyName: row.counterpartyName || null,
    categoryId: row.categoryId ?? null,
    splitTotal:
      parts.length > 1
        ? roundToCurrency(
            parts.reduce((sum, part) => sum + moneyOf(part), 0),
            currency,
          )
        : null,
    // Every part's category, for a receipt that covers the whole split charge.
    splitCategoryIds:
      parts.length > 1 ? [...new Set(parts.map(part => part.categoryId ?? null))] : null,
    taxLocked: Boolean(row.taxLocked),
    paidInCharges: await paidInChargesOf(manager, receipt, row, workspaceId, currency),
  };
}

type AttachedRowSummary = Awaited<ReturnType<typeof attachedRowSummary>>;

/** The attached row's summary for the receipt page, or null when the receipt booked its row. */
export async function attachedRowRead(
  manager: EntityManager,
  receipt: Receipt,
  workspaceId: string,
): Promise<AttachedRowSummary | null> {
  const row = await attachedRowOf(manager, receipt, workspaceId);
  return row && attachedRowSummary(manager, row, workspaceId, receipt);
}

/** A single receipt as its page reads it. */
export type ReceiptReadView = ReceiptWithCategory & {
  transactionSplit: boolean;
  attachedRow: AttachedRowSummary | null;
};

const day = (value: unknown): string =>
  value instanceof Date ? formatDay(value) : String(value ?? '').slice(0, 10);

const blank = (value: unknown) => value === null || value === undefined || value === '';

const LOCKED = ['amount', 'currency', 'date', 'transactionType'] as const;

/**
 * An attached receipt keeps its own date, amount, currency and type, as read
 * from the paper, and they are locked (#1804): the row it documents holds the
 * figures that count, and the page names them. The form sends every field, so
 * a value equal to the stored one, read in the currency's minor units, upper
 * case, by day, empty type as an expense, is no change and is left out, so the
 * stored value stays exactly as it was. Any other value is refused.
 */
function withoutLockedFigures(
  edits: Record<string, unknown>,
  stored: Receipt['parsedData'] | null | undefined,
  workspaceCurrency: string,
): Record<string, unknown> {
  const own = currencyOrOwn(stored?.currency, workspaceCurrency);
  const same: Record<(typeof LOCKED)[number], (edit: unknown, kept: unknown) => boolean> = {
    amount: (edit, kept) =>
      blank(edit) || blank(kept)
        ? blank(edit) && blank(kept)
        : roundToCurrency(Number(edit), own) === roundToCurrency(Number(kept), own),
    currency: (edit, kept) =>
      currencyOrOwn(edit as string, workspaceCurrency) ===
      currencyOrOwn(kept as string, workspaceCurrency),
    date: (edit, kept) => day(edit) === day(kept),
    transactionType: (edit, kept) => (edit || 'expense') === (kept || 'expense'),
  };
  for (const field of LOCKED) {
    if (edits[field] !== undefined && !same[field](edits[field], stored?.[field])) {
      throw new ConflictException(appError('RECEIPT_ATTACHED_FIGURES_LOCKED'));
    }
  }
  return Object.fromEntries(
    Object.entries(edits).filter(([field]) => !(LOCKED as readonly string[]).includes(field)),
  );
}

/** The documents list saves a category alone; the receipt page sends every field. */
const isCategoryPick = (edits: Record<string, unknown>) =>
  edits.categoryId !== undefined &&
  Object.keys(edits).every(field => field === 'categoryId' || field === 'category');

/**
 * A receipt's edits when it is attached to a row it did not book, or null when
 * it is not: its figures stay as stored (`withoutLockedFigures`), and its
 * category is weighed against the row's, where a pick is copied. The row's own
 * category changes nothing on the row: a receipt takes it quietly, unmarked,
 * when it has none or when it was picked in the documents list, which shows the
 * receipt's; the form showing it is no pick. A row on a filed tax return keeps
 * its category: the form's is left out, another one picked in the list refused.
 */
export async function attachedReceiptEdits(
  manager: EntityManager,
  receipt: Receipt,
  edits: Record<string, unknown> | undefined,
  workspaceId: string,
  workspaceCurrency: () => Promise<string>,
): Promise<Record<string, unknown> | null> {
  const row = edits && (await attachedRowOf(manager, receipt, workspaceId));
  if (!(edits && row)) {
    return null;
  }
  const kept = withoutLockedFigures(edits, receipt.parsedData, await workspaceCurrency());
  if (edits.categoryId === undefined) {
    return kept;
  }
  const picked = (edits.categoryId as string | null) || null;
  const pickedAlone = isCategoryPick(edits);
  if (picked !== (row.categoryId ?? null)) {
    if (!row.taxLocked) {
      return kept;
    }
    if (pickedAlone) {
      throw taxLockedConflict(1);
    }
  } else if (pickedAlone || (picked && !receipt.parsedData?.categoryId)) {
    const { categorySource: _source, categoryReason: _reason, ...own } = receipt.parsedData ?? {};
    receipt.parsedData = {
      ...own,
      categoryId: picked ?? undefined,
      ...(pickedAlone ? { category: edits.category as string | undefined } : {}),
    };
  }
  // The name goes with the id: left behind, the list would show a category that was not taken.
  const { categoryId: _id, category: _name, ...rest } = kept;
  return rest;
}
