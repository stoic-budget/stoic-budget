import { ConflictException } from '@nestjs/common';
import {
  type EntityManager,
  LessThanOrEqual,
  MoreThanOrEqual,
  Not,
  type Repository,
} from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { redactPrivate } from '../../common/utils/transaction-privacy.util';
import { TaxReturn, TaxReturnStatus } from '../../entities/tax-return.entity';
import type { Transaction } from '../../entities/transaction.entity';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { ownCurrency } from '../exchange-rates/own-currency';
import { rateOrNull } from '../exchange-rates/rate-lookup';
import { toDateOnly } from './jurisdictions.service';
import { ratedInvoiceRows, withRated } from './rated-invoice-rows';
import { returnRows } from './return-rows';
import { unratedInvoiceRows } from './unrated-invoice-rows';
import { vatFiguresOf } from './vat-figures';

/**
 * Refuses to file a period that is filed already, or that overlaps one that
 * is: the shared rows would count in both returns (a year filed beside its
 * quarters), and reopening either would unlock rows the other still claims.
 * Run inside the filing transaction: it takes the workspace's filing lock, so
 * a second filing sent at the same time waits and then sees the first.
 */
export async function assertFilable(
  manager: EntityManager,
  {
    workspaceId,
    periodStart,
    periodEnd,
  }: Pick<TaxReturn, 'workspaceId' | 'periodStart' | 'periodEnd'>,
  existing: TaxReturn | null,
): Promise<void> {
  const returns = manager.getRepository(TaxReturn);
  await lockFilings(manager, workspaceId);
  if (existing?.status === TaxReturnStatus.FILED) {
    throw new ConflictException(appError('TAX_RETURN_ALREADY_FILED'));
  }
  const overlapping = await returns.findOne({
    where: {
      workspaceId,
      status: TaxReturnStatus.FILED,
      periodStart: LessThanOrEqual(periodEnd),
      periodEnd: MoreThanOrEqual(periodStart),
    },
    select: { id: true, periodStart: true, periodEnd: true },
  });
  if (overlapping) {
    throw new ConflictException(
      appError('TAX_RETURN_PERIOD_OVERLAPS', {
        start: String(overlapping.periodStart),
        end: String(overlapping.periodEnd),
      }),
    );
  }
}

/**
 * The rows a return being reopened may unlock: those of its snapshot that no
 * other filed return holds (returns filed before overlaps were refused).
 */
export async function idsToUnlock(manager: EntityManager, reopening: TaxReturn): Promise<string[]> {
  const returns = manager.getRepository(TaxReturn);
  const own = (reopening.snapshot ?? []).map(line => line.transactionId);
  if (own.length === 0) {
    return [];
  }
  await lockFilings(manager, reopening.workspaceId);
  // Only a return whose period overlaps can hold the same rows.
  const others = await returns.find({
    where: {
      workspaceId: reopening.workspaceId,
      status: TaxReturnStatus.FILED,
      id: Not(reopening.id),
      periodStart: LessThanOrEqual(reopening.periodEnd),
      periodEnd: MoreThanOrEqual(reopening.periodStart),
    },
    select: { id: true, snapshot: true },
  });
  const held = new Set(
    others.flatMap(other => (other.snapshot ?? []).map(line => line.transactionId)),
  );
  return own.filter(id => !held.has(id));
}

/**
 * The filing time, from the database clock: `verified_at` is stamped by that
 * clock (`clock_timestamp()`), and the two are compared to tell a row
 * confirmed after the filing; the app's clock may run apart from it.
 */
export async function filingTime(manager: EntityManager): Promise<Date> {
  const [{ now }] = await manager.query('SELECT clock_timestamp() AS now');
  return new Date(now);
}

/** One filing or reopening per workspace at a time, until the transaction ends. */
export async function lockFilings(manager: EntityManager, workspaceId: string): Promise<void> {
  await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`tax-returns:${workspaceId}`]);
}

/** A row the return of its period counts today but whose filed snapshot does not hold. */
export interface NotInFiledReturnRow {
  transactionId: string;
  /** Why the filed return lacks it: confirmed, or moved in or taxed, after filing, or no rate. */
  reason: 'confirmed_late' | 'changed_late' | 'no_rate';
  date: string;
  counterparty: string;
  /**
   * What the return reports for it: the notional figure under reverse charge. Null for an
   * invoice payment waiting for a rate, whose VAT is not worked out.
   */
  taxAmount: number | null;
  /** The currency of `taxAmount`; of a waiting row, the one with no rate into `to`. */
  currency: string;
  to?: string;
  /** When it was confirmed, when known (rows confirmed before #669 have no time). */
  confirmedAt: Date | null;
}

/**
 * The rows of a filed period that the return counts today but its snapshot
 * does not hold (#669). Each is in neither this return nor the next one,
 * which selects by date, so its tax would go unreported. Of the rows the
 * return counts today (`returnRows`, figure not zero) and the snapshot lacks:
 * - a row confirmed after the filing (`verified_at`, stamped by the database
 *   on confirmation only, never by an unrelated edit) is `confirmed_late`;
 * - a row whose date, tax or counted flags changed after the filing
 *   (`return_changed_at`, stamped the same way) is `changed_late`: moved into
 *   the period, taxed, a hold posted, its statement back from the trash;
 * - a row whose day has no exchange rate into the return's currency is
 *   `no_rate`: the return leaves such rows out, so it is listed always.
 * Any other such row is unchanged since the filing and was left out by the
 * rules of that time (a return filed before a rule changed): not listed.
 */
export async function notInFiledReturn(
  transactions: Repository<Transaction>,
  rates: Pick<ExchangeRatesService, 'getRateOrNull' | 'workspaceCurrency'>,
  filed: Pick<
    TaxReturn,
    'workspaceId' | 'periodStart' | 'periodEnd' | 'filedAt' | 'snapshot' | 'currency'
  >,
): Promise<NotInFiledReturnRow[]> {
  if (!filed.filedAt) {
    return [];
  }
  const filedAt = new Date(filed.filedAt).getTime();
  const inSnapshot = new Set((filed.snapshot ?? []).map(line => line.transactionId));
  const period = [transactions, filed.workspaceId, filed.periodStart, filed.periodEnd] as const;
  // Rows whose rate has arrived are read with their figures, as the return reads them.
  const rated = await ratedInvoiceRows(...period);
  const ratedIds = new Set(rated.map(row => row.id));
  const rows = withRated(await returnRows(...period), rated);
  const listed: NotInFiledReturnRow[] = [];
  for (const row of rows) {
    // Read before redaction: a private row's side comes from the category it had.
    const tax = vatFiguresOf(row).tax;
    if (inSnapshot.has(row.id) || !Number.isFinite(tax) || tax === 0) {
      continue;
    }
    // Filing refuses a period with a waiting row, so one rated here was taxed afterwards:
    // what its stored figures will say once the schedule writes them.
    const reason =
      (await reasonLeftOut(rates, filed, row, filedAt)) ??
      (ratedIds.has(row.id) ? 'changed_late' : null);
    if (!reason) {
      continue;
    }
    redactPrivate(row, null);
    listed.push({
      transactionId: row.id,
      reason,
      date: toDateOnly(row.transactionDate),
      counterparty: row.counterpartyName,
      taxAmount: tax,
      currency: row.currency,
      confirmedAt: row.verifiedAt,
    });
  }
  // A payment waiting for a rate has no tax yet, so `returnRows` does not have it at all.
  const waiting = await unratedInvoiceRows(
    transactions,
    filed.workspaceId,
    filed.periodStart,
    filed.periodEnd,
    { rates: rates as ExchangeRatesService, currency: filed.currency.toUpperCase() },
  );
  for (const row of waiting.missing) {
    if (inSnapshot.has(row.transactionId) || ratedIds.has(row.transactionId)) continue;
    if (listed.some(item => item.transactionId === row.transactionId)) continue;
    listed.push({ ...row, reason: 'no_rate', taxAmount: null });
  }
  return listed;
}

/** Why the filed return lacks a row it would count today, or null when nothing says. */
async function reasonLeftOut(
  rates: Pick<ExchangeRatesService, 'getRateOrNull' | 'workspaceCurrency'>,
  filed: Pick<TaxReturn, 'workspaceId' | 'currency'>,
  row: Transaction,
  filedAt: number,
): Promise<NotInFiledReturnRow['reason'] | null> {
  if ((row.verifiedAt?.getTime() ?? 0) > filedAt) {
    return 'confirmed_late';
  }
  if ((row.returnChangedAt?.getTime() ?? 0) > filedAt) {
    return 'changed_late';
  }
  // No code on the row means the workspace's currency, which is not always the return's.
  const from = (await ownCurrency(rates, filed.workspaceId, row.currency)).toUpperCase();
  if (from === filed.currency.toUpperCase()) {
    return null;
  }
  const rate = await rateOrNull(
    rates,
    from,
    filed.currency,
    filed.workspaceId,
    new Date(row.transactionDate),
  );
  return rate === null ? 'no_rate' : null;
}

/** A filed return, with the rows of its period it does not hold. */
export async function withNotInFiledReturn(
  transactions: Repository<Transaction>,
  filed: TaxReturn,
  rates: Pick<ExchangeRatesService, 'getRateOrNull' | 'workspaceCurrency'>,
): Promise<TaxReturn & { notInFiledReturn: NotInFiledReturnRow[] }> {
  return { ...filed, notInFiledReturn: await notInFiledReturn(transactions, rates, filed) };
}
