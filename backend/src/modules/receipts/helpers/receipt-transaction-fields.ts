import { currencyOrOwn } from '../../../common/utils/currency.util';
import { assertAmountsWithinLimit } from '../../../common/utils/currency-amount-fit.util';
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
  const amount = bookedAmountOf(receipt.parsedData ?? {}) ?? null;
  const currency = currencyOrOwn(receipt.parsedData?.currency, workspaceCurrency);
  // The row in the currency it is booked in, before tax counts it in minor units (#1725).
  assertAmountsWithinLimit([amount], currency, 'parsedData.amount');
  return {
    statementId: null,
    workspaceId,
    transactionDate: receipt.parsedData?.date ? new Date(receipt.parsedData.date) : new Date(),
    counterpartyName,
    paymentPurpose,
    // Set here because a scan's row is confirmed with update(), which skips
    // the entity hook: the vendor may have been corrected since the upload.
    payeeKey: payeeKeyOf({ counterpartyName, paymentPurpose }),
    amount,
    currency,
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
  // The figures this edit typed, or all of them under a new currency, in the receipt's own
  // currency (#1725). One without a currency is checked again where it is booked.
  const typed = edits.currency === undefined ? edits : next;
  const lines = Array.isArray(typed.lineItems) ? (typed.lineItems as { amount?: number }[]) : [];
  assertAmountsWithinLimit(
    [typed.amount as number, typed.tax as number, ...lines.map(line => line.amount)],
    next.currency,
    'parsedData.amount',
  );
  const amountEdited = edits.amount !== undefined && cents(edits.amount) !== cents(parsed?.amount);
  if (amountEdited && next.einvoice) {
    next.einvoice = { ...next.einvoice, amountDue: null, prepaid: null };
  }
  return next;
}
