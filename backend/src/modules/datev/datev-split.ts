import type { EntityManager } from 'typeorm';
import { toMinor } from '../../common/utils/money.util';
import { TaxSource, type Transaction, TransactionType } from '../../entities/transaction.entity';
import { vatRowsOf } from '../tax/vat-parts';
import type { DatevChart } from './datev-accounts';
import type { DatevBooking } from './datev-format';
import { type DatevIssue, datevTaxKey } from './datev-tax-key';

/** One booking's amount (euro minor units) and tax key. */
export interface DatevTaxLine {
  amountMinor: number;
  taxKey: string | null;
}

export type { DatevIssue };

/** One row as bookings; with no VAT registration there are no tax keys. */
export async function datevBookings(
  manager: EntityManager,
  row: Transaction,
  options: {
    amounts: { amountMinor: number; originalMinor: number; suffix: string };
    settings: { chart: DatevChart; bankAccount: string; bankAccounts: Record<string, string> };
    vatRegistered: boolean;
    issues: DatevIssue[];
    contraAccount: string;
    date: string;
  },
): Promise<DatevBooking[]> {
  const { amounts, settings, vatRegistered, issues, contraAccount, date } = options;
  const lines = vatRegistered
    ? await datevTaxLines(manager, row, amounts, settings.chart, contraAccount, issues)
    : [{ amountMinor: amounts.amountMinor, taxKey: null }];
  return lines.map(line => ({
    ...line,
    // The bank is debited when money comes in, credited when it goes out.
    side: row.transactionType === TransactionType.INCOME ? 'S' : 'H',
    account: settings.bankAccounts[row.statement?.accountNumber ?? ''] ?? settings.bankAccount,
    contraAccount,
    date,
    documentNumber: row.documentNumber,
    text: `${(row.counterpartyName || row.paymentPurpose).slice(0, 60 - amounts.suffix.length)}${amounts.suffix}`,
  }));
}

/**
 * The booking lines of one row's VAT. A row paying invoices at several rates
 * stores their sum with no rate (#1127, #1202); a DATEV booking carries one
 * tax key, so such a row is booked once per rate part (#1219): same date and
 * document reference, each part's gross (net plus tax) as its amount, the
 * last part taking the rounding remainder so the parts add up exactly to the
 * row. Money on the row beyond its payments carries no VAT and is booked on
 * its own line with no key. The parts are in the row's currency; they are
 * scaled to the euro amount the row is booked at, again with the remainder on
 * the last line.
 *
 * Every other row is one line. A row that cannot be split (the parts no
 * longer add up to what it stores, or exceed it) stays one line and is flagged
 * `mixed_rates`, as before.
 */
export async function datevTaxLines(
  manager: EntityManager,
  row: Transaction,
  amounts: { amountMinor: number; originalMinor: number },
  chart: DatevChart,
  contraAccount: string,
  issues: DatevIssue[],
): Promise<DatevTaxLine[]> {
  const single = (): DatevTaxLine[] => [
    { amountMinor: amounts.amountMinor, taxKey: datevTaxKey(row, chart, contraAccount, issues) },
  ];
  const mixed =
    !row.taxRate && row.taxSource === TaxSource.PARSED && Number(row.taxAmount ?? 0) !== 0;
  if (!mixed) {
    return single();
  }
  const parts = (await vatRowsOf(manager, [row])).map(({ figures }) => figures);
  if (parts.length === 1 && parts[0].ratePercent === null) {
    return single();
  }

  const gross = parts.map(part =>
    toMinor(Math.abs(part.net) + (part.reverseCharge ? 0 : Math.abs(part.tax))),
  );
  const surplus = amounts.originalMinor - gross.reduce((total, value) => total + value, 0);
  if (surplus < -parts.length) {
    return single();
  }
  const lines = parts.map((part, index) => ({
    original: gross[index],
    taxKey:
      part.ratePercent === null
        ? null
        : datevTaxKey(
            {
              ...row,
              taxRate: { rate: String(part.ratePercent) },
              taxAmount: String(part.tax),
              taxReverseCharge: part.reverseCharge,
            } as unknown as Transaction,
            chart,
            contraAccount,
            issues,
          ),
  }));
  // Tolerance: a surplus of up to one cent per part is rounding in the parts and
  // goes to the last part; more than that is money no invoice payment covers,
  // booked on its own line with no key.
  if (surplus > parts.length) {
    lines.push({ original: surplus, taxKey: null });
  } else {
    lines[lines.length - 1].original += surplus;
  }

  // In euros: each line at the row's own rate of conversion, the last takes the rest.
  let booked = 0;
  const euros = lines.map(({ original, taxKey }, index) => {
    const last = index === lines.length - 1;
    const amountMinor = last
      ? amounts.amountMinor - booked
      : Math.round((original * amounts.amountMinor) / amounts.originalMinor);
    booked += amountMinor;
    return { original, amountMinor, taxKey };
  });

  // A booking of nothing, or of less than nothing (a part too small to be a
  // euro cent, a last part that took a negative remainder), is no booking: it
  // joins the largest line, so the sum stays exact and every line is above 0.
  for (let bad = euros.findIndex(isEmpty); bad !== -1; bad = euros.findIndex(isEmpty)) {
    const [dropped] = euros.splice(bad, 1);
    if (euros.length === 0) {
      return single();
    }
    const largest = euros.reduce((best, line) =>
      line.amountMinor > best.amountMinor ? line : best,
    );
    largest.amountMinor += dropped.amountMinor;
  }
  // One line left carries one part's key for the whole row: not a split.
  if (euros.length < 2 || euros.some(isEmpty)) {
    return single();
  }
  return euros.map(({ amountMinor, taxKey }) => ({ amountMinor, taxKey }));
}

const isEmpty = (line: { original: number; amountMinor: number }): boolean =>
  line.amountMinor <= 0 || line.original <= 0;
