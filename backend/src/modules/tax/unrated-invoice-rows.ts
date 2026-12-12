import { Between, IsNull, type Repository } from 'typeorm';
import { countedWhere } from '../../common/utils/counted-transactions.util';
import { logGap } from '../../common/utils/gap-log';
import { redactPrivate } from '../../common/utils/transaction-privacy.util';
import { isVersionWorkspace } from '../../common/workspaces/version-workspaces';
import { TaxSource, type Transaction } from '../../entities/transaction.entity';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { ownCurrency } from '../exchange-rates/own-currency';
import { foreignTarget, rateOrNull } from '../exchange-rates/rate-lookup';
import { invoicePartsOf } from '../payables/invoice-payment-parts';
import { toDateOnly } from './jurisdictions.service';

/**
 * The period's rows left unassessed because the invoice they pay is in a currency with no rate
 * for their day (`invoiceFiguresOf`): the return is incomplete without them. Read only: a row
 * whose rate has since arrived is listed until `refreshInvoiceRows` has written its figures; the
 * return, the UStVA, DATEV, the reserve and the threshold read those through
 * `applyArrivedRates` instead.
 */
export async function unratedInvoiceRows(
  transactions: Repository<Transaction>,
  workspaceId: string,
  periodStart: string,
  periodEnd: string,
  /** The currency the figure is in: a waiting row may lack a rate into it as well. */
  figure: { rates: ExchangeRatesService; currency: string },
) {
  const rows = await transactions.find({
    where: countedWhere({
      workspaceId,
      transferPairId: IsNull(),
      transactionDate: Between(new Date(periodStart), new Date(periodEnd)),
      taxSource: TaxSource.PARSED,
      taxAmount: IsNull(),
    }),
  });
  const missing: Array<{
    transactionId: string;
    date: string;
    currency: string;
    to?: string;
    counterparty: string;
    confirmedAt: Date | null;
  }> = [];
  const intoFigure = await foreignTarget(figure.rates, figure.currency, workspaceId);
  let version: boolean | undefined;
  for (const row of rows) {
    if (row.taxSource !== TaxSource.PARSED || row.taxAmount !== null) continue;
    // A rate service that fails is no rate, not a failed return page.
    const parts = await invoicePartsOf(transactions.manager, row).catch(() => null);
    const noRate = parts && typeof parts === 'object' && 'noRate' in parts ? parts.noRate : null;
    // A row with no code is in the workspace currency: no currency is named "" in a missing list.
    const rowCurrency = (await ownCurrency(figure.rates, workspaceId, row.currency)).toUpperCase();
    const from =
      noRate ?? (await invoiceCurrencyOf(transactions, workspaceId, row.id, rowCurrency));
    redactPrivate(row, null);
    const date = toDateOnly(row.transactionDate);
    const gap = (currency: string, to?: string) =>
      missing.push({
        transactionId: row.id,
        date,
        ...(to && to !== currency ? { currency, to } : { currency }),
        counterparty: row.counterpartyName,
        confirmedAt: row.verifiedAt,
      });
    // A past version keeps a row waiting though its rate is there: no lookup misses it, yet the
    // response has to say from which day the currency it names was missing.
    if (!noRate) {
      version ??= await isVersionWorkspace(transactions.manager, workspaceId);
      if (version) logGap(from, date);
    }
    // The invoices' money into the account's currency, and that into the figure's.
    gap(from, await foreignTarget(figure.rates, rowCurrency, workspaceId));
    if (
      rowCurrency !== figure.currency &&
      (await rateOrNull(figure.rates, rowCurrency, figure.currency, workspaceId, date)) === null
    ) {
      gap(rowCurrency, intoFigure);
    }
  }
  return { missing };
}

/** The currency of the invoice a waiting row pays; the row's own when none can be read. */
async function invoiceCurrencyOf(
  transactions: Repository<Transaction>,
  workspaceId: string,
  transactionId: string,
  fallback: string,
): Promise<string> {
  const [invoice] = await transactions.manager.query(
    `SELECT UPPER(i.currency) AS currency FROM payable_payments pp
       JOIN invoices i ON i.payable_id = pp.payable_id AND i.workspace_id = pp.workspace_id
      WHERE pp.transaction_id = $1 AND pp.workspace_id = $2 LIMIT 1`,
    [transactionId, workspaceId],
  );
  return invoice?.currency ?? fallback;
}

/**
 * What each waiting row lacks, by row id. A sum over earnings or sales leaves such a row out and
 * names it: counted gross, its VAT would be in the figure.
 */
export async function waitingRowGaps(...period: Parameters<typeof unratedInvoiceRows>) {
  const { missing } = await unratedInvoiceRows(...period);
  const byRow = new Map<string, typeof missing>();
  for (const gap of missing) {
    byRow.set(gap.transactionId, [...(byRow.get(gap.transactionId) ?? []), gap]);
  }
  return byRow;
}
