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
import { NOT_READ_NOTE } from '../../parsing/helpers/scan-reading-notes.helper';

/**
 * The row a receipt books, from its fields as they stand. Without a date the
 * transaction date is today's; callers that may lack one leave it out
 * (`scanTransactionUpdate`).
 *
 * The amount is held to its currency's limit before tax counts it (#1725): always for a new
 * booking, and for a row already booked (`booked`) only when its amount or currency changes, so a
 * vendor edit still reaches a row booked before the limit.
 */
export function receiptTransactionFields(
  receipt: Receipt,
  workspaceId: string,
  workspaceCurrency: string,
  categoryId?: string,
  booked?: Pick<Transaction, 'amount' | 'currency'>,
): Partial<Transaction> {
  const transactionType =
    receipt.parsedData?.transactionType === 'income'
      ? TransactionType.INCOME
      : TransactionType.EXPENSE;

  const counterpartyName = receipt.parsedData?.vendor || receipt.subject || 'Unknown';
  const paymentPurpose = receipt.parsedData?.vendor || receipt.subject || '';
  const amount = bookedAmountOf(receipt.parsedData ?? {}) ?? null;
  const currency = currencyOrOwn(receipt.parsedData?.currency, workspaceCurrency);
  const rebooked =
    !booked || Number(booked.amount) !== Number(amount) || booked.currency !== currency;
  if (rebooked) {
    assertAmountsWithinLimit([amount], currency, 'parsedData.amount');
  }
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
 * from the XML and the draft lines from the photo, never taken from the client.
 * An e-invoice whose amount is changed by hand books what was entered: the
 * XML's amount due and prepaid no longer describe it, so the prepaid rule is
 * dropped (#1130).
 *
 * A receipt with no currency of its own is in `workspaceCurrency`, as the form shows it.
 */
export function withReceiptEdits(
  parsed: Receipt['parsedData'] | null | undefined,
  { einvoice: _einvoice, draftLineItems: _draft, ...edits }: Record<string, unknown>,
  workspaceCurrency: string,
): NonNullable<Receipt['parsedData']> {
  const next = { ...(parsed ?? {}), ...edits } as NonNullable<Receipt['parsedData']>;
  // The form sends the currency back too: only a different one re-checks every figure.
  const currency = currencyOrOwn(next.currency, workspaceCurrency);
  const newCurrency = currency !== currencyOrOwn(parsed?.currency, workspaceCurrency);
  assertChangedFiguresWithinLimit(parsed, next, currency, newCurrency);
  const amountEdited = edits.amount !== undefined && cents(edits.amount) !== cents(parsed?.amount);
  if (amountEdited && next.einvoice) {
    next.einvoice = { ...next.einvoice, amountDue: null, prepaid: null };
  }
  // "Could not be read, fill it in" has been done once the amount and the date are there.
  if (next.amount && next.date && next.validationIssues?.includes(NOT_READ_NOTE)) {
    next.validationIssues = next.validationIssues.filter(issue => issue !== NOT_READ_NOTE);
  }
  return next;
}

/**
 * The receipt's fields with the edit form's changes applied (`withReceiptEdits`). Where a category
 * came from is the server's to say, never the client's: a category a person picked on the receipt
 * is theirs, and teaches the payee.
 */
export function withFormEdits(
  parsed: Receipt['parsedData'] | null | undefined,
  formEdits: Record<string, unknown>,
  workspaceCurrency: string,
  byPerson: boolean,
): NonNullable<Receipt['parsedData']> {
  const { categorySource: _source, categoryReason: _reason, ...edits } = formEdits;
  const next = withReceiptEdits(parsed, edits, workspaceCurrency);
  if (byPerson && formEdits.categoryId !== undefined) {
    next.categorySource = formEdits.categoryId ? TransactionCategorySource.MANUAL : null;
    next.categoryReason = null;
  }
  return next;
}

type ReceiptFigures = { amount?: unknown; tax?: unknown; lineItems?: unknown };
const lineAmounts = (figures: ReceiptFigures | null | undefined): number[] =>
  Array.isArray(figures?.lineItems)
    ? (figures.lineItems as Array<{ amount?: unknown }>).map(line => Number(line?.amount))
    : [];

/**
 * The receipt's figures an edit changed, or all of them under a new currency, held to the limit of
 * the receipt's currency (#1725). Autosave sends every figure back, so one equal to the stored
 * figure is left alone, past the limit or not.
 */
function assertChangedFiguresWithinLimit(
  stored: ReceiptFigures | null | undefined,
  next: ReceiptFigures,
  currency: string,
  newCurrency: boolean,
): void {
  const fresh = (key: 'amount' | 'tax') =>
    newCurrency || Number(next[key]) !== Number(stored?.[key]) ? [next[key] as number] : [];
  const storedLines = new Set(newCurrency ? [] : lineAmounts(stored));
  assertAmountsWithinLimit(fresh('amount'), currency, 'parsedData.amount');
  assertAmountsWithinLimit(fresh('tax'), currency, 'parsedData.tax');
  assertAmountsWithinLimit(
    lineAmounts(next).filter(amount => !storedLines.has(amount)),
    currency,
    'parsedData.lineItems.amount',
  );
}
