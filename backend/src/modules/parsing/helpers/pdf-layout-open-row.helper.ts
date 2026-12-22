import type { LaidOutRow } from './pdf-layout-columns.helper';
import type { LayoutTransaction } from './pdf-layout-table.helper';
import type { DateParts } from './statement-date.helper';

const IBAN = /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/;

/** Adds a line's text to a transaction; an IBAN beside the counterparty is its account. */
export function appendText(transaction: LayoutTransaction, laidOut: LaidOutRow) {
  const description = laidOut.text.description ?? [];
  const counterparty = (laidOut.text.counterparty ?? []).filter(word => {
    if (IBAN.test(word) && !transaction.counterpartyAccount) {
      transaction.counterpartyAccount = word;
      return false;
    }
    return true;
  });
  transaction.description = [transaction.description, ...description].join(' ').trim();
  transaction.counterparty = [transaction.counterparty, ...counterparty].join(' ').trim();
}

/** The transaction a dated line with money opens. */
export function openTransaction(
  date: { parts: DateParts; text: string },
  laidOut: LaidOutRow,
): LayoutTransaction {
  const transaction: LayoutTransaction = {
    date: date.parts,
    dateText: date.text,
    description: '',
    firstLine: '',
    counterparty: '',
  };
  for (const { role, value, plus } of laidOut.amounts) {
    if (role === 'debit') {
      transaction.debit = Math.abs(value);
    } else if (role === 'credit') {
      transaction.credit = Math.abs(value);
    } else if (role === 'amount') {
      transaction.amount = value;
      transaction.plusMarked = plus;
    } else if (role === 'balance') {
      transaction.balance = value;
    }
  }
  appendText(transaction, laidOut);
  transaction.firstLine = transaction.description;
  return transaction;
}

/** A dated line with a balance alone moves no money. */
export function isBalanceLine(transaction: LayoutTransaction): boolean {
  return (
    transaction.debit === undefined &&
    transaction.credit === undefined &&
    transaction.amount === undefined
  );
}
