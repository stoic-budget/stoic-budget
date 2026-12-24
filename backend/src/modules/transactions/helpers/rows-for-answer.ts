import { appDefaultCurrency, fillOwnCurrency } from '../../../common/utils/currency.util';
import { canReadPrivate, redactPrivateRows } from '../../../common/utils/transaction-privacy.util';
import type { Transaction } from '../../../entities/transaction.entity';
import type { ExchangeRatesService } from '../../exchange-rates/exchange-rates.service';
import { isGeneratedEntryFile } from '../../statements/generated-entry-file';

/** Rows as the caller may read them, a row with no currency in the workspace's (all rows share one workspace). */
export async function rowsForAnswer(
  rates: ExchangeRatesService,
  rows: Transaction[],
  viewerMemberId: string | null,
): Promise<Transaction[]> {
  const own = rows[0] && (await rates.workspaceCurrency(rows[0].workspaceId));
  for (const row of rows) {
    nameReimbursedExpense(row, viewerMemberId);
    markGeneratedDocument(row);
  }
  return fillOwnCurrency(redactPrivateRows(rows, viewerMemberId), own || appDefaultCurrency());
}

/**
 * The expense a repayment pays back, as the drawer names it ("Reimburses: 10 Dec ·
 * Friend One"): its day and merchant, or neither when the viewer may not read it
 * (or the repayment itself). Replaces the joined row, so nothing else of it leaves.
 */
function nameReimbursedExpense(row: Transaction, viewerMemberId: string | null): void {
  const expense = row.reimbursementOf;
  if (!expense) return;
  const hidden = !(canReadPrivate(expense, viewerMemberId) && canReadPrivate(row, viewerMemberId));
  const named = {
    id: expense.id,
    transactionDate: hidden ? null : expense.transactionDate,
    counterpartyName: hidden ? null : expense.counterpartyName,
    hidden,
  };
  (row as { reimbursementOf: unknown }).reimbursementOf = named;
}

/** Where the row's statement is loaded: whether it is only a generated file, with nothing to open. */
function markGeneratedDocument(row: Transaction): void {
  if (row.statement) {
    (row as { generatedDocument?: boolean }).generatedDocument = isGeneratedEntryFile(
      row.statement,
    );
  }
}

export async function rowForAnswer(
  rates: ExchangeRatesService,
  row: Promise<Transaction>,
  viewerMemberId: string | null,
): Promise<Transaction> {
  const [answered] = await rowsForAnswer(rates, [await row], viewerMemberId);
  return answered;
}
