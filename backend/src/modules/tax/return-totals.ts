import type { Repository } from 'typeorm';
import { convertMinor, fromMinor, toMinor } from '../../common/utils/money.util';
import { redactPrivate } from '../../common/utils/transaction-privacy.util';
import type { TaxReturnSnapshotLine } from '../../entities/tax-return.entity';
import type { Transaction } from '../../entities/transaction.entity';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { ownCurrency } from '../exchange-rates/own-currency';
import { foreignTarget, rateOrNull } from '../exchange-rates/rate-lookup';
import { type ReturnGaps, returnGaps } from './awaiting-review';
import { toDateOnly } from './jurisdictions.service';
import { ratedInvoiceRows, withRated } from './rated-invoice-rows';
import { returnRows } from './return-rows';
import { unratedInvoiceRows } from './unrated-invoice-rows';
import { vatRowsOf } from './vat-parts';

export interface ReturnTotals extends ReturnGaps {
  outputTax: number;
  inputTax: number;
  netPayable: number;
  currency: string;
  lines: TaxReturnSnapshotLine[];
  /**
   * Rows left out because no exchange rate exists for their day, once per pair they lack. A
   * return with any of these is incomplete and cannot be filed.
   */
  missingRates: Array<{
    transactionId: string;
    date: string;
    currency: string;
    /** The currency the rate has to lead into; absent when that is the workspace currency. */
    to?: string;
    counterparty: string;
  }>;
}

/** A period's figures in `currency`, each row at the rate of its own day. */
export async function computeReturnTotals(
  repository: Repository<Transaction>,
  rates: ExchangeRatesService,
  currency: string,
  {
    workspaceId,
    periodStart,
    periodEnd,
  }: Record<'workspaceId' | 'periodStart' | 'periodEnd', string>,
  /** Filing locks the rows, so it takes only what they store. */
  { asStored = false } = {},
): Promise<ReturnTotals> {
  const stored = await returnRows(repository, workspaceId, periodStart, periodEnd);
  const rated = asStored
    ? []
    : await ratedInvoiceRows(repository, workspaceId, periodStart, periodEnd);
  const ratedIds = new Set(rated.map(row => row.id));
  const transactions = withRated(stored, rated);
  const unrated = await unratedInvoiceRows(repository, workspaceId, periodStart, periodEnd, {
    rates,
    currency,
  });
  let outputMinor = 0;
  let inputMinor = 0;
  const lines: TaxReturnSnapshotLine[] = [];
  // By row: a row split by rate is one row missing its rate, not one per part.
  const missingRates = new Map<string, ReturnTotals['missingRates'][number]>();

  // A row paying an invoice with no rate for its day has no figures at all: it is missing too.
  for (const { confirmedAt: _, ...row } of unrated.missing) {
    if (ratedIds.has(row.transactionId)) continue;
    missingRates.set(`${row.transactionId}:${row.currency}`, row);
  }
  const to = await foreignTarget(rates, currency, workspaceId);

  // Under reverse charge nothing was charged, so the figure the return
  // reports is the notional one — on both sides, where the two entries
  // cancel and leave the net unchanged. The category's type decides the
  // side, and a refund takes from the side it undoes. A row paying invoices
  // at several rates is one line per rate.
  const manager = repository.manager;
  for (const { transaction, figures } of await vatRowsOf(manager, transactions)) {
    // A return is the workspace's document, frozen into a snapshot on filing:
    // a private row's tax counts, its counterparty is nobody's to read there.
    // Redacted once its side is known: redaction drops the category it had.
    redactPrivate(transaction, null);

    if (!Number.isFinite(figures.tax) || figures.tax === 0) {
      continue;
    }

    // No code on the row means the workspace's currency, which is not always the return's.
    const from = (await ownCurrency(rates, workspaceId, transaction.currency)).toUpperCase();
    // Never a made-up 1: that would put a dollar figure into a tenge return as if it were tenge.
    const rate =
      from === currency
        ? 1
        : await rateOrNull(
            rates,
            from,
            currency,
            workspaceId,
            new Date(transaction.transactionDate),
          );
    if (rate === null) {
      missingRates.set(`${transaction.id}:${from}`, {
        transactionId: transaction.id,
        date: toDateOnly(transaction.transactionDate),
        currency: from,
        ...(to && to !== from ? { to } : {}),
        counterparty: transaction.counterpartyName,
      });
      continue;
    }

    // Rounded once, on the converted figure, so the line and the total agree.
    const convertedMinor = convertMinor(toMinor(figures.tax, from), from, currency, rate);

    if (figures.reverseCharge) {
      outputMinor += convertedMinor;
      inputMinor += convertedMinor;
    } else if (figures.sale) {
      outputMinor += convertedMinor;
    } else {
      inputMinor += convertedMinor;
    }

    lines.push({
      transactionId: transaction.id,
      date: toDateOnly(transaction.transactionDate),
      counterparty: transaction.counterpartyName,
      direction: figures.reverseCharge ? 'reverse_charge' : figures.sale ? 'output' : 'input',
      currency: from,
      taxAmount: figures.tax,
      netAmount: figures.net,
      ratePercent: figures.ratePercent,
      exchangeRate: rate,
      taxAmountConverted: fromMinor(convertedMinor, currency),
    });
  }

  return {
    outputTax: fromMinor(outputMinor, currency),
    inputTax: fromMinor(inputMinor, currency),
    netPayable: fromMinor(outputMinor - inputMinor, currency),
    currency,
    lines,
    missingRates: [...missingRates.values()],
    ...(await returnGaps(repository, workspaceId, periodStart, periodEnd, [...ratedIds])),
  };
}
