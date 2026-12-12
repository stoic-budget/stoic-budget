import type { Repository } from 'typeorm';
import { onlyCounted } from '../../common/utils/counted-transactions.util';
import { canReadPrivate } from '../../common/utils/transaction-privacy.util';
import type { Transaction } from '../../entities/transaction.entity';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { noteMissing } from '../exchange-rates/missing-days';
import { applyArrivedRates } from '../tax/rated-invoice-rows';
import { unratedInvoiceRows } from '../tax/unrated-invoice-rows';

/**
 * The period's rows to book, and those that cannot be yet: an invoice's VAT is unknown while its
 * currency has no rate, and a booking without its VAT key would be wrong. Their days go to `noRate`.
 */
export async function datevRows(
  transactions: Repository<Transaction>,
  {
    workspaceId,
    from,
    to,
    viewerMemberId,
    vatRegistered,
    rates,
  }: {
    workspaceId: string;
    from: string;
    to: string;
    viewerMemberId: string | null;
    vatRegistered: boolean;
    rates: ExchangeRatesService;
  },
  noRate: Map<string, string>,
): Promise<{ rows: Transaction[]; waiting: ReadonlySet<string> }> {
  const unrated = vatRegistered
    ? (await unratedInvoiceRows(transactions, workspaceId, from, to, { rates, currency: 'EUR' }))
        .missing
    : [];
  const rows = (
    await onlyCounted(
      transactions
        .createQueryBuilder('t')
        .leftJoinAndSelect('t.category', 'c')
        .leftJoinAndSelect('t.privateCategory', 'pc')
        .leftJoinAndSelect('t.taxRate', 'r')
        .leftJoinAndSelect('t.statement', 'st')
        .where('t.workspaceId = :workspaceId', { workspaceId })
        // A transfer between the business's own accounts is not a booking against a category.
        .andWhere('t.transferPairId IS NULL')
        .andWhere('t.transactionDate BETWEEN :from AND :to', { from, to }),
      't',
    )
      .orderBy('t.transactionDate', 'ASC')
      .addOrderBy('t.id', 'ASC')
      .getMany()
  ).filter(row => canReadPrivate(row, viewerMemberId));

  // A row whose rate has arrived is booked with the figures the schedule will write.
  const rated = vatRegistered ? await applyArrivedRates(transactions, workspaceId, rows) : [];
  const arrived = new Set(rated.map(row => row.id));

  const waiting = new Set<string>();
  for (const gap of unrated) {
    if (arrived.has(gap.transactionId) || !rows.some(row => row.id === gap.transactionId)) continue;
    noteMissing(noRate, gap.currency, gap.date, gap.to);
    waiting.add(gap.transactionId);
  }
  return { rows, waiting };
}
