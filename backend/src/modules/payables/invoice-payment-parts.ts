import { type EntityManager, In } from 'typeorm';
import { roundHalfAwayFromZero, toMinor } from '../../common/utils/money.util';
import { loadCurrency } from '../../common/utils/workspace-time-zone.util';
import { Invoice } from '../../entities/invoice.entity';
import { InvoiceLineItem } from '../../entities/invoice-line-item.entity';
import { Payable, PayableDirection, PayableSource } from '../../entities/payable.entity';
import { PayablePayment } from '../../entities/payable-payment.entity';
import { TaxRate } from '../../entities/tax-rate.entity';
import { type Transaction, TransactionType } from '../../entities/transaction.entity';
import { Workspace } from '../../entities/workspace.entity';
import { ownCurrency } from '../exchange-rates/own-currency';
import { docDecimals, priceLines } from '../invoices/invoice-pricing';

/** One rate's part of what a row received for invoices, in the row's currency and minor units. */
export interface InvoicePart {
  /** NULL for the lines the invoice charged no VAT on. */
  taxRateId: string | null;
  ratePercent: number | null;
  reverseCharge: boolean;
  taxMinor: number;
  notionalMinor: number;
  netMinor: number;
}

export type RowFacts = Pick<
  Transaction,
  'id' | 'workspaceId' | 'amount' | 'credit' | 'currency' | 'transactionType' | 'transactionDate'
>;

/** The rate of a day, `from` → `to`; null when none is known. Never 1 for want of one. */
export type DayRate = (
  from: string,
  to: string,
  date: Date,
  workspaceId: string,
) => Promise<number | null>;

let dayRate: DayRate | null = null;

/**
 * A row in another currency than its invoices, met inside a transaction: its
 * figures need the day's rate, looked up once the transaction has committed.
 */
export const AFTER_COMMIT = 'after-commit';

/** The row pays invoices in `noRate`, and its day has no rate: its VAT cannot be stated yet. */
export type Unrated = { noRate: string };

/** Set once by the tax module, which has the exchange rates (see `TransactionTaxSubscriber`). */
export function setInvoiceDayRate(lookup: DayRate): void {
  dayRate = lookup;
}

interface Group {
  taxRateId: string | null;
  taxMinor: number;
  notionalMinor: number;
  grossMinor: number;
}

const sumOf = <T>(items: T[], value: (item: T) => number) =>
  items.reduce((sum, item) => sum + value(item), 0);

const largestBy = <T>(items: T[], value: (item: T) => number) =>
  items.reduce((best, item) => (Math.abs(value(item)) > Math.abs(value(best)) ? item : best));

/**
 * An invoice's money by rate: its lines priced as the PDF and the e-invoice
 * print them, grouped by tax rate. The totals the invoice was issued with win
 * over the lines priced again (a rate edited in place since): the difference
 * goes to the largest group. Null when the issued tax has no rated line to go to.
 */
async function groupsOf(manager: EntityManager, invoice: Invoice): Promise<Group[] | null> {
  const lines = await manager
    .getRepository(InvoiceLineItem)
    .find({ where: { invoiceId: invoice.id }, order: { sortOrder: 'ASC' } });
  const priced = await priceLines(
    manager,
    lines,
    invoice.pricesIncludeTax,
    invoice.pricingVersion,
    docDecimals(invoice),
  );
  const byRate = new Map<string | null, Group>();
  lines.forEach((line, index) => {
    const group = byRate.get(line.taxRateId) ?? {
      taxRateId: line.taxRateId,
      taxMinor: 0,
      notionalMinor: 0,
      grossMinor: 0,
    };
    group.taxMinor += priced[index].taxMinor;
    group.notionalMinor += priced[index].notionalTaxMinor;
    group.grossMinor += priced[index].grossMinor;
    byRate.set(line.taxRateId, group);
  });
  const groups = [...byRate.values()];
  if (groups.length === 0) return null;
  const taxDrift = toMinor(Number(invoice.taxTotal)) - sumOf(groups, group => group.taxMinor);
  const charging = groups.filter(group => group.taxRateId && group.taxMinor !== 0);
  if (taxDrift !== 0) {
    if (charging.length === 0) return null;
    const group = largestBy(charging, item => item.taxMinor);
    group.taxMinor += taxDrift;
    group.notionalMinor = group.taxMinor;
  }
  largestBy(groups, group => group.grossMinor).grossMinor +=
    toMinor(Number(invoice.total)) - sumOf(groups, group => group.grossMinor);
  return groups;
}

/**
 * What a row received for invoices, part by part: one part per tax rate of the
 * invoices it pays (#1127), or null when the row is not only invoices' money
 * and the engine assesses it.
 *
 * - Every payment on the row must be on an invoice's receivable: a row that
 *   also pays another bill holds money no invoice describes.
 * - The parts come from the recorded payments, not from the row's amount: each
 *   payment takes its share of every rate group of its invoice, in payment-date
 *   order, as the tax its payments up to and including it cover less the tax
 *   of the ones before, each rounded once. The payment that completes an
 *   invoice takes the remainder, so the payments add up to the invoice. The
 *   share is of what the client paid, fee included: the processor's fee is its
 *   own charge and does not lower the VAT of the sale.
 * - A row in the invoices' currency must hold the payments (less their fees);
 *   money on it beyond them is not the invoices' and carries no VAT here. A row
 *   in another currency (a bank that converted the payment) takes the
 *   invoices' figures at the rate the bank converted at (its amount over what
 *   the payments brought in), but never above the day's rate: a row carrying
 *   other money too would otherwise lend that money's VAT to the invoices. With
 *   no rate for the day the answer is `Unrated`. Inside a transaction the
 *   answer is `AFTER_COMMIT`: the caller asks again once it has committed.
 * - Lines with no tax rate are what the invoice said: no VAT.
 * - Reverse charge: no tax and no notional tax. The seller owes none; the
 *   buyer accounts for it (#1158), whatever rate the line names.
 */
export async function invoicePartsOf(
  manager: EntityManager,
  row: RowFacts,
): Promise<InvoicePart[] | null | typeof AFTER_COMMIT | Unrated> {
  const { workspaceId } = row;
  if (row.transactionType !== TransactionType.INCOME) return null;
  const payments = manager.getRepository(PayablePayment);
  const onRow = await payments.find({ where: { transactionId: row.id, workspaceId } });
  if (onRow.length === 0) return null;
  const payableIds = [...new Set(onRow.map(payment => payment.payableId))];
  const payables = await manager
    .getRepository(Payable)
    .find({ where: { id: In(payableIds), workspaceId } });
  const isInvoice = (payable: Payable) =>
    payable.source === PayableSource.INVOICE && payable.direction === PayableDirection.RECEIVABLE;
  if (payables.length !== payableIds.length || !payables.every(isInvoice)) return null;
  const invoices = await manager
    .getRepository(Invoice)
    .find({ where: { payableId: In(payableIds), workspaceId } });
  if (invoices.length !== payableIds.length) return null;
  const currencies = new Set(invoices.map(invoice => invoice.currency.toUpperCase()));
  if (currencies.size !== 1) return null;

  const rowMinor = toMinor(Math.abs(Number(row.amount ?? row.credit ?? 0)));
  const receivedMinor = sumOf(
    onRow,
    payment => toMinor(Number(payment.amount)) - toMinor(Number(payment.feeAmount ?? 0)),
  );
  // A row with no code is in the workspace currency: it is no foreign row, and names no rate for "".
  const rowCurrency = (
    await ownCurrency(
      { workspaceCurrency: (id, hard) => loadCurrency(manager.getRepository(Workspace), id, hard) },
      workspaceId,
      row.currency,
      true,
    )
  ).toUpperCase();
  const sameCurrency = currencies.has(rowCurrency);
  if (receivedMinor <= 0 || (sameCurrency && rowMinor < receivedMinor)) return null;
  // The day's rate is read on connections of its own and may be fetched from
  // the network: never while this manager holds a transaction, whose locks
  // and connection would be held through it (pool starvation).
  if (!sameCurrency && manager.queryRunner?.isTransactionActive) return AFTER_COMMIT;
  const factor = sameCurrency
    ? 1
    : await factorOf(row, rowCurrency, [...currencies][0], rowMinor / receivedMinor);
  if (factor === null) return { noRate: [...currencies][0] };

  const parts = new Map<string | null, Group & { netMinor: number }>();
  for (const payment of onRow) {
    const invoice = invoices.find(item => item.payableId === payment.payableId) as Invoice;
    const groups = await groupsOf(manager, invoice);
    const totalMinor = toMinor(Number(invoice.total));
    if (!groups || totalMinor <= 0) return null;
    const all = await payments.find({
      where: { payableId: payment.payableId, workspaceId },
      order: { paidOn: 'ASC', createdAt: 'ASC', id: 'ASC' },
    });
    const beforeMinor = sumOf(
      all.slice(
        0,
        all.findIndex(other => other.id === payment.id),
      ),
      other => toMinor(Number(other.amount)),
    );
    const paidMinor = toMinor(Number(payment.amount));
    const covered = (amount: number, paid: number) =>
      roundHalfAwayFromZero((amount * Math.min(paid, totalMinor)) / totalMinor);
    const shareOf = (amount: number) =>
      covered(amount, beforeMinor + paidMinor) - covered(amount, beforeMinor);
    const shares = groups.map(group => ({
      taxRateId: group.taxRateId,
      taxMinor: shareOf(group.taxMinor),
      notionalMinor: shareOf(group.notionalMinor),
      grossMinor: shareOf(group.grossMinor),
    }));
    // The groups' shares add up to the payment.
    largestBy(shares, share => share.grossMinor).grossMinor +=
      paidMinor - sumOf(shares, share => share.grossMinor);
    for (const share of shares) {
      const part = parts.get(share.taxRateId) ?? {
        taxRateId: share.taxRateId,
        taxMinor: 0,
        notionalMinor: 0,
        grossMinor: 0,
        netMinor: 0,
      };
      part.taxMinor += share.taxMinor;
      part.notionalMinor += share.notionalMinor;
      part.netMinor += share.grossMinor - share.taxMinor;
      parts.set(share.taxRateId, part);
    }
  }

  const rateIds = [...parts.keys()].filter((id): id is string => Boolean(id));
  const rates =
    rateIds.length > 0
      ? await manager.getRepository(TaxRate).find({ where: { id: In(rateIds), workspaceId } })
      : [];
  if (rates.length !== rateIds.length) return null;
  const converted = (minor: number) => roundHalfAwayFromZero(minor * factor);
  return [...parts.values()].map(part => {
    const rate = rates.find(item => item.id === part.taxRateId);
    return {
      taxRateId: part.taxRateId,
      ratePercent: rate ? Number(rate.rate) : null,
      reverseCharge: rate?.isReverseCharge ?? false,
      taxMinor: converted(part.taxMinor),
      notionalMinor: rate?.isReverseCharge ? 0 : converted(part.notionalMinor),
      netMinor: converted(part.netMinor),
    };
  });
}

/** The bank's rate for the invoices' money on a row in another currency, capped at the day's rate. */
async function factorOf(
  row: RowFacts,
  rowCurrency: string,
  from: string,
  bank: number,
): Promise<number | null> {
  const day = await dayRate?.(from, rowCurrency, new Date(row.transactionDate), row.workspaceId);
  return day ? Math.min(bank, day) : null;
}
