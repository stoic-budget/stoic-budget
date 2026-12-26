import { ConflictException } from '@nestjs/common';
import { appError } from '../../../common/errors/app-error';
import type { Receipt } from '../../../entities/receipt.entity';
import type { Transaction } from '../../../entities/transaction.entity';

/**
 * The bank row an approval attaches the receipt to: the one picked (`null` is
 * "a new expense"), else the stored suggestion. A suggestion stored before the
 * match left a scan's own row out may still name that row; it is not a bank
 * row to attach to. A suggestion withheld from the uploader names no row, so
 * an approve that names none is refused rather than booked as a new expense.
 */
export function attachTarget(
  picked: string | null | undefined,
  receipt: Pick<Receipt, 'metadata'>,
  scanTransaction: Pick<Transaction, 'id'> | null,
): string | null {
  if (picked !== undefined) {
    return picked;
  }
  if (receipt.metadata?.transactionMatchWithheld) {
    throw new ConflictException(appError('RECEIPT_SUGGESTION_UNAVAILABLE'));
  }
  const suggested = receipt.metadata?.transactionMatch?.transactionIds ?? [];
  return suggested.find(id => id !== scanTransaction?.id) ?? null;
}
