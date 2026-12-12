import { Between, IsNull, type Repository } from 'typeorm';
import { countedWhere } from '../../common/utils/counted-transactions.util';
import { isVersionWorkspace } from '../../common/workspaces/version-workspaces';
import { TaxRate } from '../../entities/tax-rate.entity';
import { TaxSource, type Transaction } from '../../entities/transaction.entity';
import { AFTER_COMMIT } from '../payables/invoice-payment-parts';
import { invoiceFiguresOf } from '../payables/invoice-payment-tax';

/**
 * The period's waiting invoice rows whose rate has arrived since, carrying the figures
 * `refreshInvoiceRows` will write. For a read, which writes nothing: until the schedule runs, the
 * return would otherwise miss a row the rates page shows as rated. A past version keeps the
 * figures it was copied with.
 */
export async function ratedInvoiceRows(
  transactions: Repository<Transaction>,
  workspaceId: string,
  periodStart: string,
  periodEnd: string,
): Promise<Transaction[]> {
  const waiting = await transactions.find({
    where: countedWhere({
      workspaceId,
      transferPairId: IsNull(),
      transactionDate: Between(new Date(periodStart), new Date(periodEnd)),
      taxSource: TaxSource.PARSED,
      taxAmount: IsNull(),
      taxLocked: false,
    }),
    relations: { category: true, privateCategory: true },
  });
  return applyArrivedRates(transactions, workspaceId, waiting);
}

/**
 * Gives those of `rows` that wait for a rate which has arrived since their figures, in memory:
 * the one way a figure reads such a row before the schedule has written it. Answers the rows it
 * rated.
 */
export async function applyArrivedRates(
  transactions: Repository<Transaction>,
  workspaceId: string,
  candidates: Transaction[],
): Promise<Transaction[]> {
  const rows = candidates.filter(
    row => row.taxSource === TaxSource.PARSED && row.taxAmount === null && !row.taxLocked,
  );
  if (rows.length === 0 || (await isVersionWorkspace(transactions.manager, workspaceId))) {
    return [];
  }
  const rated: Transaction[] = [];
  for (const row of rows) {
    // A rate service that fails is no rate: the row stays listed as waiting.
    const figures = await invoiceFiguresOf(transactions.manager, row).catch(() => null);
    if (!figures || figures === AFTER_COMMIT || figures.taxAmount === null) continue;
    Object.assign(row, figures);
    row.taxRate = figures.taxRateId
      ? await transactions.manager.findOne(TaxRate, {
          where: { id: figures.taxRateId, workspaceId },
        })
      : null;
    rated.push(row);
  }
  return rated;
}

/** The stored rows of a period with the rated ones among them, still in date order. */
export function withRated(stored: Transaction[], rated: Transaction[]): Transaction[] {
  if (rated.length === 0) return stored;
  const day = (row: Transaction) => new Date(row.transactionDate).getTime();
  return [...stored, ...rated].sort((a, b) => day(a) - day(b));
}
