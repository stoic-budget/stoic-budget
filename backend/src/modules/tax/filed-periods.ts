import { ConflictException } from '@nestjs/common';
import {
  Between,
  type EntityManager,
  IsNull,
  LessThanOrEqual,
  MoreThan,
  MoreThanOrEqual,
  Not,
  type Repository,
} from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { countedWhere } from '../../common/utils/counted-transactions.util';
import { redactPrivate } from '../../common/utils/transaction-privacy.util';
import { TaxReturn, TaxReturnStatus } from '../../entities/tax-return.entity';
import type { Transaction } from '../../entities/transaction.entity';
import { changesTheReturn } from './awaiting-review';
import { toDateOnly } from './jurisdictions.service';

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

/** One filing or reopening per workspace at a time, until the transaction ends. */
async function lockFilings(manager: EntityManager, workspaceId: string): Promise<void> {
  await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`tax-returns:${workspaceId}`]);
}

/** A row the filed return would hold now, confirmed (or added) after it was filed. */
export interface ConfirmedAfterFilingRow {
  transactionId: string;
  date: string;
  counterparty: string;
  taxAmount: number;
  currency: string;
  confirmedAt: Date;
}

/**
 * The period's rows confirmed after its return was filed (#669): they are in
 * neither the filed snapshot nor the next period's return, which selects by
 * date, so their tax would go unreported. Same selection as the return
 * (counted, not a transfer, with tax that changes it), minus the snapshot's
 * own rows. Rows confirmed before `verified_at` existed have it NULL and
 * count as confirmed before any filing.
 */
export async function confirmedAfterFiling(
  transactions: Repository<Transaction>,
  filed: Pick<TaxReturn, 'workspaceId' | 'periodStart' | 'periodEnd' | 'filedAt' | 'snapshot'>,
): Promise<ConfirmedAfterFilingRow[]> {
  if (!filed.filedAt) {
    return [];
  }
  const rows = await transactions.find({
    where: countedWhere({
      workspaceId: filed.workspaceId,
      transferPairId: IsNull(),
      transactionDate: Between(new Date(filed.periodStart), new Date(filed.periodEnd)),
      taxAmount: changesTheReturn(),
      verifiedAt: MoreThan(new Date(filed.filedAt)),
    }),
    order: { transactionDate: 'ASC' },
  });
  const inSnapshot = new Set((filed.snapshot ?? []).map(line => line.transactionId));
  return rows
    .filter(row => !inSnapshot.has(row.id))
    .map(row => redactPrivate(row, null))
    .map(row => ({
      transactionId: row.id,
      date: toDateOnly(row.transactionDate),
      counterparty: row.counterpartyName,
      taxAmount: Number(row.taxAmount),
      currency: row.currency,
      // biome-ignore lint/style/noNonNullAssertion: selected by `verifiedAt > filedAt`.
      confirmedAt: row.verifiedAt!,
    }));
}

/** A filed return, with the rows confirmed after it was filed. */
export async function withConfirmedAfterFiling(
  transactions: Repository<Transaction>,
  filed: TaxReturn,
): Promise<TaxReturn & { confirmedAfterFiling: ConfirmedAfterFilingRow[] }> {
  return { ...filed, confirmedAfterFiling: await confirmedAfterFiling(transactions, filed) };
}
