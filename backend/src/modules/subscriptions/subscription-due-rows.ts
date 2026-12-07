import { In, type Repository } from 'typeorm';
import { roundToScale } from '../../common/utils/money.util';
import { type Invoice, InvoiceStatus } from '../../entities/invoice.entity';
import { type Payable, PayableDirection, PayableStatus } from '../../entities/payable.entity';
import { outstandingOf } from '../payables/payable-money';

export interface DueRow {
  subscriptionId: string;
  vendorName: string;
  vendorDomain: string | null;
  amounts: (number | null)[];
  kind: 'payable' | 'invoice';
}

/**
 * Open bills and sent invoices due inside the horizon, one row each, bucketed by due month.
 * A bill counts at what is still owed on it.
 */
export async function dueRows(
  repositories: { payables?: Repository<Payable>; invoices?: Repository<Invoice> },
  workspaceId: string,
  from: Date,
  horizon: number,
  convert: (amount: number, currency: string) => Promise<number>,
  /** True for a currency `convert` found no rate for: that cell is null, not a face value. */
  isMissing: (currency: string) => boolean = () => false,
): Promise<DueRow[]> {
  const cell = async (amount: number, currency: string): Promise<number | null> => {
    const converted = await convert(amount, currency);
    return isMissing(currency) ? null : roundToScale(converted);
  };
  const start = new Date(from.getFullYear(), from.getMonth(), 1);
  const end = new Date(from.getFullYear(), from.getMonth() + horizon, 1);
  const bucket = (due: Date | string | null): number => {
    if (!due) return -1;
    const date = new Date(due);
    if (date < start || date >= end) return -1;
    return (date.getFullYear() - start.getFullYear()) * 12 + date.getMonth() - start.getMonth();
  };
  const rows: DueRow[] = [];

  const payables = repositories.payables
    ? await repositories.payables.find({
        where: {
          workspaceId,
          direction: PayableDirection.PAYABLE,
          status: In([
            PayableStatus.TO_PAY,
            PayableStatus.SCHEDULED,
            PayableStatus.OVERDUE,
            PayableStatus.PARTIALLY_PAID,
          ]),
        },
      })
    : [];
  for (const payable of payables) {
    const index = bucket(payable.dueDate);
    if (index < 0 || (payable as { deletedAt?: Date | null }).deletedAt) continue;
    // A partly paid bill is still owed, but only what is left of it.
    const owed = outstandingOf(payable);
    if (owed <= 0) continue;
    const amounts: (number | null)[] = Array.from({ length: horizon }, () => 0);
    amounts[index] = await cell(owed, payable.currency);
    rows.push({
      subscriptionId: payable.id,
      vendorName: payable.vendor,
      vendorDomain: null,
      amounts,
      kind: 'payable',
    });
  }

  const invoices = repositories.invoices
    ? await repositories.invoices.find({
        where: { workspaceId, status: In([InvoiceStatus.SENT, InvoiceStatus.OVERDUE]) },
        relations: {
          client: true,
        },
      })
    : [];
  for (const invoice of invoices) {
    const index = bucket(invoice.dueDate);
    if (index < 0) continue;
    const amounts: (number | null)[] = Array.from({ length: horizon }, () => 0);
    amounts[index] = await cell(Number(invoice.total), invoice.currency);
    const client = (invoice as { client?: { name?: string } }).client;
    rows.push({
      subscriptionId: invoice.id,
      vendorName: client?.name || invoice.invoiceNumber || 'Invoice',
      vendorDomain: null,
      amounts,
      kind: 'invoice',
    });
  }
  return rows;
}
