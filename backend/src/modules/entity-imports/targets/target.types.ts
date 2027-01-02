import type { EntityManager } from 'typeorm';
import type { ImportCreatedRef, ImportUpdatedRef } from '../../../entities/import-batch.entity';
import type { Replacement } from '../helpers/import-replace';
import type { ImportTargetKind } from '../target-aliases';

export type RowStatus = 'created' | 'updated' | 'skipped' | 'error';

export interface RowResult {
  index: number;
  status: RowStatus;
  /** Machine-readable reason for skipped/error rows (translated on the client). */
  reason?: string;
  /** What the reason is about, as the sheet wrote it ("din" or "AUS$" for `unknown_currency`, "US$ / CAD" for `two_currencies`). */
  detail?: string;
  id?: string;
}

export interface ImportContext {
  workspaceId: string;
  userId: string;
  manager: EntityManager;
  currency: string;
  fileName: string | null;
  categorize: boolean;
  /** Transactions only: the account named for the rows, or null to find it. */
  walletId: string | null;
  /** Trades only: the investment account holdings are matched in, or null for all of them. */
  investmentAccountId: string | null;
  /** Trades only: create a holding a row names that the account does not have. */
  createMissingHoldings: boolean;
  /** Transactions only: just the rows dated in it (`YYYY-MM-DD`, ends included); null takes all. */
  period: { from: string | null; to: string | null } | null;
  /** The statement this import takes the place of. */
  replaces: Replacement | null;
  /** The sheet's header row; empty when the client sent none. */
  headers: string[];
  /** Read a mapped cell of a row; '' when the field is not mapped. */
  cell(row: string[], field: string): string;
  /** Category by name, created on first use; null for a blank name. */
  category(name: string, type: 'income' | 'expense'): Promise<string | null>;
  created: ImportCreatedRef[];
  updated: ImportUpdatedRef[];
}

export interface ImportTarget {
  kind: ImportTargetKind;
  /** Rows stay in input order; every row gets exactly one result. */
  run(rows: string[][], ctx: ImportContext, dryRun: boolean): Promise<RowResult[]>;
}
