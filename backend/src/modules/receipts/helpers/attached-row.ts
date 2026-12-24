import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import { currencyOrOwn } from '../../../common/utils/currency.util';
import type { Receipt } from '../../../entities/receipt.entity';
import { Statement } from '../../../entities/statement.entity';
import { Transaction, TransactionType } from '../../../entities/transaction.entity';
import type { ReceiptWithCategory } from './attach-receipt-categories';

/**
 * Whether the receipt booked this row itself rather than being attached to an
 * existing one: the row approval created, the row on its own scan's statement,
 * or a row with no statement, wallet or crypto wallet (a bank row always has a
 * statement), for receipts approved before the app kept `createdTransaction`.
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

/** The attached row as the receipt page names it; a split row by its whole charge. */
export async function attachedRowSummary(
  manager: EntityManager,
  row: Transaction,
  workspaceId: string,
) {
  const parts = row.splitGroupId
    ? await manager.getRepository(Transaction).find({
        where: { splitGroupId: row.splitGroupId, workspaceId },
        select: { id: true, amount: true },
      })
    : [row];
  return {
    id: row.id,
    statementId: row.statementId,
    transactionDate: day(row.transactionDate),
    amount: parts.reduce((sum, part) => sum + Math.abs(Number(part.amount ?? 0)), 0),
    currency: row.currency || null,
    transactionType: row.transactionType === TransactionType.INCOME ? 'income' : 'expense',
    counterpartyName: row.counterpartyName || null,
    categoryId: row.categoryId ?? null,
  };
}

/** A single receipt as its page reads it. */
export type ReceiptReadView = ReceiptWithCategory & {
  transactionSplit: boolean;
  attachedRow: AttachedRowSummary | null;
};

const day = (value: unknown): string =>
  value instanceof Date ? value.toISOString().slice(0, 10) : String(value ?? '').slice(0, 10);

const blank = (value: unknown) => value === null || value === undefined || value === '';

const sameAmount = (a: unknown, b: unknown) =>
  blank(a) || blank(b)
    ? blank(a) && blank(b)
    : Math.round(Number(a) * 100) === Math.round(Number(b) * 100);

type AttachedRowSummary = Awaited<ReturnType<typeof attachedRowSummary>>;

/**
 * An attached receipt's date, amount, currency and type are the row's to hold
 * (#1804): the form shows the row's, locked, and an edit that would change one
 * is refused rather than saved on the receipt alone. The form sends every
 * field, so a value equal to the receipt's stored one or to the row's is no
 * change (a save then brings a receipt that had parted from its row back to
 * it): a currency left empty is the workspace's, a type left empty an expense.
 */
export function assertAttachedFiguresKept(
  edits: Record<string, unknown>,
  stored: Receipt['parsedData'] | null | undefined,
  row: AttachedRowSummary,
  workspaceCurrency: string,
): void {
  const currency = (value: unknown) => currencyOrOwn(value as string, workspaceCurrency);
  const type = (value: unknown) => value || 'expense';
  const kept = (edit: unknown, values: unknown[], same: (a: unknown, b: unknown) => boolean) =>
    edit === undefined || values.some(value => same(edit, value));
  const ok =
    kept(edits.amount, [stored?.amount, row.amount], sameAmount) &&
    kept(edits.date, [stored?.date, row.transactionDate], (a, b) => day(a) === day(b)) &&
    kept(edits.currency, [stored?.currency, row.currency], (a, b) => currency(a) === currency(b)) &&
    kept(
      edits.transactionType,
      [stored?.transactionType, row.transactionType],
      (a, b) => type(a) === type(b),
    );
  if (!ok) {
    throw new ConflictException(appError('RECEIPT_ATTACHED_FIGURES_LOCKED'));
  }
}
