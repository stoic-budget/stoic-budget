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
import { toDateOnly } from './jurisdictions.service';
import { returnRows } from './return-rows';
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
async function lockFilings(manager: EntityManager, workspaceId: string): Promise<void> {
  await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`tax-returns:${workspaceId}`]);
}

/** A row the return of its period counts today but whose filed snapshot does not hold. */
export interface NotInFiledReturnRow {
  transactionId: string;
  date: string;
  counterparty: string;
  /** What the return reports for it: the notional figure under reverse charge. */
  taxAmount: number;
  currency: string;
  /** When it was confirmed, when known (rows confirmed before #669 have no time). */
  confirmedAt: Date | null;
}

/**
 * The rows a filed period would hold if it were filed today but its snapshot
 * does not (#669): confirmed late, dated into the period, given their tax, a
 * bank hold that posted. Each is in neither this return nor the next one,
 * which selects by date, so its tax would go unreported. The rule: a row the
 * return counts today (`returnRows`, figure not zero), not in the snapshot,
 * and changed (`updated_at`) or confirmed (`verified_at`) after the filing. A row unchanged since then was the same at
 * filing and left out by the rules of the time (a return filed before some
 * rule changed), so listing it would only be noise. A row whose day has no
 * exchange rate is listed too: it is not in the return either.
 */
export async function notInFiledReturn(
  transactions: Repository<Transaction>,
  filed: Pick<TaxReturn, 'workspaceId' | 'periodStart' | 'periodEnd' | 'filedAt' | 'snapshot'>,
): Promise<NotInFiledReturnRow[]> {
  if (!filed.filedAt) {
    return [];
  }
  const filedAt = new Date(filed.filedAt).getTime();
  const inSnapshot = new Set((filed.snapshot ?? []).map(line => line.transactionId));
  const rows = await returnRows(
    transactions,
    filed.workspaceId,
    filed.periodStart,
    filed.periodEnd,
  );
  return rows.flatMap(row => {
    // The confirm time counts too: plain SQL leaves updated_at alone.
    const changed = Math.max(new Date(row.updatedAt).getTime(), row.verifiedAt?.getTime() ?? 0);
    const changedSince = changed > filedAt;
    if (inSnapshot.has(row.id) || !changedSince) {
      return [];
    }
    // Read before redaction: a private row's side comes from the category it had.
    const tax = vatFiguresOf(row).tax;
    if (!Number.isFinite(tax) || tax === 0) {
      return [];
    }
    redactPrivate(row, null);
    return [
      {
        transactionId: row.id,
        date: toDateOnly(row.transactionDate),
        counterparty: row.counterpartyName,
        taxAmount: tax,
        currency: row.currency,
        confirmedAt: row.verifiedAt,
      },
    ];
  });
}

/** A filed return, with the rows of its period it does not hold. */
export async function withNotInFiledReturn(
  transactions: Repository<Transaction>,
  filed: TaxReturn,
): Promise<TaxReturn & { notInFiledReturn: NotInFiledReturnRow[] }> {
  return { ...filed, notInFiledReturn: await notInFiledReturn(transactions, filed) };
}
