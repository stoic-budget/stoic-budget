import type { Repository } from 'typeorm';
import type { LedgerAccount } from '../../entities';
import { LedgerPostingError, type LedgerPostingService } from './ledger-posting.service';

/**
 * The currencies the ledger could not book for want of a rate: rows that failed on one, and,
 * while the openings are queued, the opening balances whose day has none.
 */
export async function ledgerMissingRates(
  repository: Repository<LedgerAccount>,
  posting: LedgerPostingService,
  workspaceId: string,
  baseCurrency: string,
  openingsDirty: boolean,
): Promise<string[]> {
  const rows: Array<{ currency: string | null }> = await repository.query(
    `SELECT DISTINCT substring("ledger_error" FROM '^FX_RATE_MISSING: No ([A-Z]{3})->') AS "currency"
       FROM "transactions"
      WHERE "workspace_id" = $1 AND "ledger_dirty" AND "ledger_error" LIKE 'FX_RATE_MISSING:%'`,
    [workspaceId],
  );
  const missing = new Set(rows.flatMap(row => row.currency ?? []));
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
        if (!(error instanceof LedgerPostingError)) throw error;
        missing.add(currency);
      }
    }
  }
  return [...missing].sort();
}
