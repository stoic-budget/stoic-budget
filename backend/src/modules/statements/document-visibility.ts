import { And, Equal, In, Raw, type Repository } from 'typeorm';
import {
  PRIVACY_VIEWER_PARAM,
  PRIVATE_PLACEHOLDER,
  readablePrivateSql,
} from '../../common/utils/transaction-privacy.util';
import type { Receipt } from '../../entities/receipt.entity';
import type { Statement } from '../../entities/statement.entity';

/**
 * Rows that must not leave with a document: a row only another member can read. "Is
 * not true", so an owner-only row without an owner, or a viewer who is no member
 * (an API key), hides it too: plain NOT would answer null and let it through.
 */
const hiddenRowOf = (alias: string, param?: string): string =>
  `${readablePrivateSql(alias, param)} IS NOT TRUE`;

export type HiddenRowParams = Awaited<ReturnType<typeof hiddenRowParams>>;

/** The parameters every `...HoldsHiddenRowSql` fragment reads. */
export const HIDDEN_WORKSPACE_PARAM = 'hiddenWorkspaceId';
export const HIDDEN_ROWS_EXIST_PARAM = 'hiddenRowsExist';

const WS = `:${HIDDEN_WORKSPACE_PARAM}`;

/**
 * Read once per request, before the query that filters: whether the workspace holds
 * any row only another member can read. Without one the fragments below are
 * constant false and the query pays nothing for them. Keyed on the rows, never on who
 * is a member: the rows of a member who left are hidden for everyone.
 */
export async function hiddenRowParams(
  source: { query(sql: string, params: unknown[]): Promise<unknown> },
  workspaceId: string,
  viewerMemberId: string | null,
) {
  const rows = (await source.query(
    `SELECT EXISTS (SELECT 1 FROM transactions dh
      WHERE dh.workspace_id = $1 AND ${hiddenRowOf('dh', '$2')}) AS hidden`,
    [workspaceId, viewerMemberId],
  )) as { hidden: boolean }[];
  return {
    [PRIVACY_VIEWER_PARAM]: viewerMemberId,
    [HIDDEN_WORKSPACE_PARAM]: workspaceId,
    [HIDDEN_ROWS_EXIST_PARAM]: rows[0]?.hidden !== false,
  };
}

const ANY_HIDDEN_ROW_SQL = `CAST(:${HIDDEN_ROWS_EXIST_PARAM} AS boolean)`;

const hiddenRow = (alias: string): string =>
  `${alias}.workspace_id = ${WS} AND ${hiddenRowOf(alias)}`;

/**
 * The receipts with such a row, read from the rows outwards, so the cost follows
 * the number of rows only their owner can read, not the number of receipts: the one
 * a receipt is attached to, the rows of its scan, and the split parts of the one it
 * is attached to. A receipt may come twice; the callers only ask whether it is there.
 */
const HIDDEN_RECEIPTS_SQL = `SELECT dr.id, dr.statement_id FROM receipts dr JOIN transactions dh ON dh.id = dr.transaction_id
     WHERE dr.workspace_id = ${WS} AND ${hiddenRow('dh')}
   UNION ALL SELECT dr.id, dr.statement_id FROM receipts dr JOIN transactions dh ON dh.statement_id = dr.statement_id
     WHERE dr.workspace_id = ${WS} AND ${hiddenRow('dh')}
   UNION ALL SELECT dr.id, dr.statement_id FROM receipts dr
     JOIN transactions db ON db.id = dr.transaction_id AND db.workspace_id = dr.workspace_id
     JOIN transactions dh ON dh.split_group_id = db.split_group_id
     WHERE dr.workspace_id = ${WS} AND ${hiddenRow('dh')}`;

/**
 * A receipt's rows: the one it is attached to with its split parts, and its scan's own.
 * Written as an EXISTS over that set, so a `NOT` in front of it becomes an anti-join.
 */
export const receiptHoldsHiddenRowSql = (receipt: string): string =>
  `EXISTS (SELECT 1 FROM (${HIDDEN_RECEIPTS_SQL}) hr WHERE hr.id = ${receipt}.id AND ${ANY_HIDDEN_ROW_SQL})`;

/**
 * A statement's own rows, and those of the receipt whose scan it is. Grouped, so the
 * set is as large as the number of such statements and is hashed once even where it
 * sits inside an OR.
 */
export const statementHoldsHiddenRowSql = (statement: string): string =>
  `(${ANY_HIDDEN_ROW_SQL} AND ${statement}.id IN (
   SELECT hs.id FROM (
     SELECT dh.statement_id AS id FROM transactions dh WHERE ${hiddenRow('dh')}
     UNION ALL SELECT hr.statement_id FROM (${HIDDEN_RECEIPTS_SQL}) hr) hs
   WHERE hs.id IS NOT NULL GROUP BY hs.id))`;

/**
 * Which of these documents the viewer may take the file of: those of the
 * workspace with no row only another member can read. Every route that serves a
 * document's file, its image or its contents asks this, and answers for a
 * document that is not readable as for one that is not there.
 */
export async function readableStatementIds(
  statements: Repository<Statement>,
  workspaceId: string,
  ids: string[],
  viewerMemberId: string | null,
  hidden?: HiddenRowParams,
): Promise<Set<string>> {
  const found = await statements
    .createQueryBuilder('statement')
    .select('statement.id', 'id')
    .where({ workspaceId, id: In(ids) })
    .andWhere(
      `NOT ${statementHoldsHiddenRowSql('statement')}`,
      hidden ?? (await hiddenRowParams(statements, workspaceId, viewerMemberId)),
    )
    .getRawMany<{ id: string }>();
  return new Set(found.map(row => row.id));
}

export async function readableReceiptIds(
  receipts: Repository<Receipt>,
  workspaceId: string,
  ids: string[],
  viewerMemberId: string | null,
): Promise<Set<string>> {
  const found = await receipts
    .createQueryBuilder('receipt')
    .select('receipt.id', 'id')
    .where({ workspaceId, id: In(ids) })
    .andWhere(
      `NOT ${receiptHoldsHiddenRowSql('receipt')}`,
      await hiddenRowParams(receipts, workspaceId, viewerMemberId),
    )
    .getRawMany<{ id: string }>();
  return new Set(found.map(row => row.id));
}

/**
 * `where.id` for a find over receipts: only those with no row another member
 * alone can read, so a list and its total leave the others out. Works on the
 * table alias TypeORM gives a find, taken from the column it is asked about.
 */
export const readableReceiptWhere = async (
  receipts: Repository<Receipt>,
  workspaceId: string,
  viewerMemberId: string | null,
) =>
  Raw(
    column => `NOT ${receiptHoldsHiddenRowSql(column.slice(0, column.lastIndexOf('.')))}`,
    await hiddenRowParams(receipts, workspaceId, viewerMemberId),
  );

/** `where` for one receipt of the workspace, found only if the viewer may read it. */
export const readableReceiptFind = async (
  receipts: Repository<Receipt>,
  workspaceId: string,
  viewerMemberId: string | null,
  id: string,
) => ({
  workspaceId,
  id: And(Equal(id), await readableReceiptWhere(receipts, workspaceId, viewerMemberId)),
});

/** What a document that is not the viewer's to read shows of itself, with the flag the app reads. */
interface Describable {
  id: string;
  fileName: string;
  parsingDetails?: { importPreview?: unknown } | null;
  fileAvailable?: boolean;
}

/** Whether `withholdDescriptors` took the descriptors off this document. */
export const fileWithheld = (item: object): boolean =>
  (item as { fileAvailable?: boolean }).fileAvailable === false;

/**
 * Takes the descriptors off the documents the viewer may not read the file of,
 * as review does for such a row: the file name reads as the placeholder, what
 * the import read of the merchant is dropped and `fileAvailable` is false.
 * Amounts and totals stay, as for the rows themselves.
 */
export async function withholdDescriptors<T extends Describable>(
  statements: Repository<Statement>,
  workspaceId: string,
  items: T[],
  viewerMemberId: string | null,
  hidden?: HiddenRowParams,
): Promise<T[]> {
  if (items.length === 0) {
    return items;
  }
  const readable = await readableStatementIds(
    statements,
    workspaceId,
    items.map(item => item.id),
    viewerMemberId,
    hidden,
  );
  for (const item of items.filter(candidate => !readable.has(candidate.id))) {
    item.fileName = PRIVATE_PLACEHOLDER;
    item.fileAvailable = false;
    if (item.parsingDetails) {
      const { importPreview: _dropped, ...rest } = item.parsingDetails;
      item.parsingDetails = rest;
    }
  }
  return items;
}
