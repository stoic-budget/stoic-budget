import { Logger } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { logGap } from '../../common/utils/gap-log';
import type { LedgerAccount } from '../../entities';
import type { LedgerPostingService } from './ledger-posting.service';
import type { ReportFreshness } from './ledger-reports.types';

const logger = new Logger('LedgerFreshness');

/** Whether the ledger has caught up with its sources, and what it could not book for want of a rate. */
export async function ledgerFreshness(
  repository: Repository<LedgerAccount>,
  posting: LedgerPostingService,
  workspaceId: string,
  baseCurrency: string,
  pendingTransactions: number,
): Promise<ReportFreshness> {
  // Dirty and already attempted: an opening failed. Merely queued ones are about to be booked.
  const [state]: Array<{ n: string; openings: boolean }> = await repository.query(
    `SELECT count(*) AS n,
            (SELECT "ledger_openings_dirty" AND "ledger_openings_attempted_at" IS NOT NULL
               FROM "workspaces" WHERE "id" = $1) AS "openings"
       FROM "transactions"
      WHERE "workspace_id" = $1 AND "ledger_dirty" AND "ledger_error" IS NOT NULL`,
    [workspaceId],
  );
  const openings = Boolean(state?.openings);
  const missingRates = await ledgerMissingRates(
    repository,
    posting,
    workspaceId,
    baseCurrency,
    openings,
  );
  return {
    // A failed opening balance is not in the books either.
    upToDate: pendingTransactions === 0 && !openings,
    pendingTransactions,
    failingTransactions: Number(state?.n ?? 0),
    ...(missingRates.length > 0 ? { missingRates } : {}),
  };
}

/**
 * The currencies the ledger could not book for want of a rate: rows that failed on one, and,
 * while the openings are queued, the opening balances whose day has none.
 */
async function ledgerMissingRates(
  repository: Repository<LedgerAccount>,
  posting: LedgerPostingService,
  workspaceId: string,
  baseCurrency: string,
  openingsDirty: boolean,
): Promise<string[]> {
  const rows: Array<{ currency: string | null; date: string | null }> = await repository.query(
    `SELECT substring("ledger_error" FROM '^FX_RATE_MISSING: No ([A-Z]{3})->') AS "currency",
            to_char(min("transaction_date"), 'YYYY-MM-DD') AS "date"
       FROM "transactions"
      WHERE "workspace_id" = $1 AND "ledger_dirty" AND "ledger_error" LIKE 'FX_RATE_MISSING:%'
      GROUP BY 1`,
    [workspaceId],
  );
  const missing = new Set(rows.flatMap(row => row.currency ?? []));
  for (const row of rows) {
    if (row.currency && row.date) logGap(row.currency, row.date);
  }
  if (openingsDirty) {
    const openings: Array<{ currency: string; date: string }> = await repository.query(
      `SELECT upper(o."currency") AS "currency", to_char(o."day", 'YYYY-MM-DD') AS "date" FROM (
         (SELECT DISTINCT ON ("bank_name", "account_number", "currency")
                 "currency"::text AS "currency", "balance_start" AS "balance",
                 coalesce("statement_date_from", "created_at") AS "day"
            FROM "statements" WHERE "workspace_id" = $1 AND "deleted_at" IS NULL
           ORDER BY "bank_name", "account_number", "currency", "statement_date_from", "created_at")
         UNION ALL
         SELECT w."currency"::text, w."initial_balance",
                coalesce((SELECT min(t."transaction_date") FROM "transactions" t
                           WHERE t."wallet_id" = w."id" AND t."workspace_id" = $1), w."created_at")
           FROM "wallets" w WHERE w."workspace_id" = $1 AND w."is_active"
       ) o WHERE o."balance" <> 0 AND upper(o."currency") <> $2`,
      [workspaceId, baseCurrency],
    );
    for (const { currency, date } of openings) {
      try {
        await posting.rateFor(currency, baseCurrency, date, workspaceId);
      } catch (error) {
        // A lookup that fails is no rate, not a failed report.
        logger.warn(`No rate for ${currency} on ${date}: ${String(error)}`);
        missing.add(currency);
      }
    }
  }
  return [...missing].sort();
}
