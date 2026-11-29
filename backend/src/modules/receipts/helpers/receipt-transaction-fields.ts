import { currencyCodeOrDefault } from '../../../common/utils/currency.util';
import { payeeKeyOf } from '../../../common/utils/payee-key.util';
import type { Receipt } from '../../../entities/receipt.entity';
import {
  type Transaction,
  TransactionCategorySource,
  TransactionType,
} from '../../../entities/transaction.entity';
import { bookedAmountOf } from '../../e-invoices/einvoice-summary';

/**
 * The row a receipt books, from its fields as they stand. Without a date the
 * transaction date is today's; callers that may lack one leave it out
 * (`scanTransactionUpdate`).
 */
export function receiptTransactionFields(
  receipt: Receipt,
  workspaceId: string,
  workspaceCurrency: string,
  categoryId?: string,
): Partial<Transaction> {
  const transactionType =
    receipt.parsedData?.transactionType === 'income'
      ? TransactionType.INCOME
      : TransactionType.EXPENSE;

  const counterpartyName = receipt.parsedData?.vendor || receipt.subject || 'Unknown';
  const paymentPurpose = receipt.parsedData?.vendor || receipt.subject || '';
  return {
    statementId: null,
    workspaceId,
    transactionDate: receipt.parsedData?.date ? new Date(receipt.parsedData.date) : new Date(),
    counterpartyName,
    paymentPurpose,
    // Set here because a scan's row is confirmed with update(), which skips
    // the entity hook: the vendor may have been corrected since the upload.
    payeeKey: payeeKeyOf({ counterpartyName, paymentPurpose }),
    amount: bookedAmountOf(receipt.parsedData ?? {}) ?? null,
    currency: currencyCodeOrDefault(receipt.parsedData?.currency, workspaceCurrency),
    // A category passed in is the one the person picked while approving.
    ...(categoryId
      ? { categoryId, categorySource: TransactionCategorySource.MANUAL, categoryReason: null }
      : {
          categoryId: receipt.parsedData?.categoryId || null,
          categorySource: receipt.parsedData?.categorySource ?? null,
          categoryReason: receipt.parsedData?.categoryReason ?? null,
        }),
    transactionType,
  };
}

const cents = (value: unknown) => Math.round(Number(value) * 100);

/**
 * The receipt's fields with an edit applied. The e-invoice summary is read
 * from the XML, never taken from the client. An e-invoice whose amount is
 * changed by hand books what was entered: the XML's amount due and prepaid no
 * longer describe it, so the prepaid rule is dropped (#1130).
 */
export function withReceiptEdits(
  parsed: Receipt['parsedData'] | null | undefined,
  { einvoice: _einvoice, ...edits }: Record<string, unknown>,
): NonNullable<Receipt['parsedData']> {
  const next = { ...(parsed ?? {}), ...edits } as NonNullable<Receipt['parsedData']>;
  const amountEdited = edits.amount !== undefined && cents(edits.amount) !== cents(parsed?.amount);
  if (amountEdited && next.einvoice) {
    next.einvoice = { ...next.einvoice, amountDue: null, prepaid: null };
  }
  return next;
}
