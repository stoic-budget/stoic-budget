import { Between, IsNull, type Repository } from 'typeorm';
import { countedWhere } from '../../common/utils/counted-transactions.util';
import { redactPrivate } from '../../common/utils/transaction-privacy.util';
import { TaxSource, type Transaction } from '../../entities/transaction.entity';
import { invoicePartsOf } from '../payables/invoice-payment-parts';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { foreignTarget, rateOrNull } from '../exchange-rates/rate-lookup';
import { syncInvoiceRows } from '../payables/invoice-payment-tax';
import { toDateOnly } from './jurisdictions.service';

/**
 * The period's rows left unassessed because the invoice they pay is in a currency with no rate
 * for their day (`invoiceFiguresOf`): the return is incomplete without them. One whose rate has
 * since arrived (from the feed, which announces nothing) gets its figures here and is counted
 * in `resolved`: rows read before this call are then out of date.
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
  }> = [];
  let resolved = 0;
  const intoFigure = await foreignTarget(figure.rates, figure.currency, workspaceId);
  for (const row of rows) {
    if (row.taxSource !== TaxSource.PARSED || row.taxAmount !== null) continue;
    // A rate service that fails is no rate, not a failed return page.
    const parts = await invoicePartsOf(transactions.manager, row).catch(() => ({
      noRate: row.currency,
    }));
    if (!(parts && typeof parts === 'object' && 'noRate' in parts)) {
      await syncInvoiceRows(transactions.manager, workspaceId, [row.id]);
      resolved++;
      continue;
    }
    redactPrivate(row, null);
    const date = toDateOnly(row.transactionDate);
    const rowCurrency = row.currency.toUpperCase();
    const gap = (currency: string, to?: string) =>
      missing.push({
        transactionId: row.id,
        date,
        ...(to && to !== currency ? { currency, to } : { currency }),
        counterparty: row.counterpartyName,
      });
    // The invoices' money into the account's currency, and that into the figure's.
    gap(parts.noRate, await foreignTarget(figure.rates, rowCurrency, workspaceId));
    if (
      rowCurrency !== figure.currency &&
      (await rateOrNull(figure.rates, rowCurrency, figure.currency, workspaceId, date)) === null
    ) {
      gap(rowCurrency, intoFigure);
    }
  }
  return { missing, resolved };
}
