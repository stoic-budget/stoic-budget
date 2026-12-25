import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { ErrorCode } from '../../../common/errors/app-error';
import { appError } from '../../../common/errors/app-error';

type Snapshot = Record<string, unknown>;

/** What the row cannot do without: gone since, it stays deleted, saying which. */
const REQUIRED: ReadonlyArray<{ key: string; table: string; code: ErrorCode }> = [
  { key: 'categoryId', table: 'categories', code: 'AUDIT_ROLLBACK_CATEGORY_GONE' },
  { key: 'walletId', table: 'wallets', code: 'AUDIT_ROLLBACK_ACCOUNT_GONE' },
  // Deleting the wallet deletes its rows (ON DELETE CASCADE): the row goes with it.
  { key: 'cryptoWalletId', table: 'crypto_wallets', code: 'AUDIT_ROLLBACK_ACCOUNT_GONE' },
  { key: 'branchId', table: 'branches', code: 'AUDIT_ROLLBACK_BRANCH_GONE' },
  // A fee or an interest row goes with the row it belongs to (ON DELETE CASCADE).
  { key: 'transferFeeOfId', table: 'transactions', code: 'AUDIT_ROLLBACK_PARENT_GONE' },
  { key: 'loanInterestOfId', table: 'transactions', code: 'AUDIT_ROLLBACK_PARENT_GONE' },
];

/**
 * What the row comes back without, as the database itself lets go of it when
 * the record is deleted (ON DELETE SET NULL). The relation the snapshot kept
 * beside an id goes with it.
 */
const LET_GO: ReadonlyArray<{ key: string; relation?: string; table: string }> = [
  { key: 'privateCategoryId', relation: 'privateCategory', table: 'categories' },
  { key: 'taxRateId', relation: 'taxRate', table: 'tax_rates' },
  { key: 'taxRuleId', relation: 'taxRule', table: 'tax_rules' },
  { key: 'importSessionId', relation: 'importSession', table: 'import_sessions' },
];

const exists = async (
  manager: EntityManager,
  table: string,
  id: string,
  workspaceId: string,
): Promise<boolean> =>
  (
    (await manager.query(`SELECT 1 FROM ${table} WHERE id = $1 AND workspace_id = $2`, [
      id,
      workspaceId,
    ])) as unknown[]
  ).length > 0;

/**
 * The payee a merge folded this one into (`PayeesService.merge` names the
 * payees it folded in on its entry), following later merges; null when the
 * payee is gone for good.
 */
async function payeeNow(
  manager: EntityManager,
  workspaceId: string,
  payeeId: string,
): Promise<string | null> {
  let id = payeeId;
  for (let hops = 0; hops < 5; hops++) {
    if (await exists(manager, 'payees', id, workspaceId)) return id;
    const [merged] = (await manager.query(
      `SELECT entity_id FROM audit_events
        WHERE workspace_id = $1 AND entity_type = 'payee' AND action = 'update'
          AND meta -> 'mergedPayees' @> jsonb_build_array(jsonb_build_object('id', $2::text))
        ORDER BY created_at DESC LIMIT 1`,
      [workspaceId, id],
    )) as Array<{ entity_id: string }>;
    if (!merged) return null;
    id = merged.entity_id;
  }
  return null;
}

/**
 * A deleted row's snapshot as it can come back now (#1774), or a named refusal:
 * - its statement deleted for good, or in the trash (the row would not show);
 * - its category, account (a crypto wallet too) or branch gone, or the row a
 *   fee or interest row belongs to;
 * - the member who owned it gone: a private row is never shared, so it stays
 *   deleted; a shared one comes back with no owner, as a removal leaves rows;
 * - a payee merged away since comes back as the payee it was merged into, and
 *   one deleted comes back unset, its name still on the row;
 * - a private category, tax rate, tax rule, import or investment account gone
 *   comes back unset, as the database lets go of a live row's.
 */
export async function referencesNow(
  manager: EntityManager,
  workspaceId: string,
  snapshot: Snapshot,
): Promise<Snapshot> {
  const row: Snapshot = { ...snapshot };
  if (typeof row.statementId === 'string') {
    const [statement] = (await manager.query(
      'SELECT deleted_at FROM statements WHERE id = $1 AND workspace_id = $2',
      [row.statementId, workspaceId],
    )) as Array<{ deleted_at: Date | null }>;
    if (!statement) throw new ConflictException(appError('AUDIT_ROLLBACK_STATEMENT_GONE'));
    if (statement.deleted_at) {
      throw new ConflictException(appError('AUDIT_ROLLBACK_STATEMENT_IN_TRASH'));
    }
  }
  for (const { key, table, code } of REQUIRED) {
    const id = row[key];
    if (typeof id === 'string' && !(await exists(manager, table, id, workspaceId))) {
      throw new ConflictException(appError(code));
    }
  }
  // A member removed takes the owner off their shared rows; a private row stays theirs.
  if (
    typeof row.ownerMemberId === 'string' &&
    !(await exists(manager, 'workspace_members', row.ownerMemberId, workspaceId))
  ) {
    if (row.isPrivate === true) throw new ConflictException(appError('AUDIT_ROLLBACK_OWNER_LEFT'));
    row.ownerMemberId = null;
    row.ownerMember = undefined;
  }
  // The investment account deleted: the row stops being a move into it, as
  // `InvestmentsService.deleteAccount` leaves the live rows that bought into it.
  if (
    typeof row.investmentAccountId === 'string' &&
    !(await exists(manager, 'balance_accounts', row.investmentAccountId, workspaceId))
  ) {
    Object.assign(row, {
      investmentAccountId: null,
      transferPairId: null,
      transferPairSource: null,
      transferPairKind: null,
    });
  }
  for (const { key, relation, table } of LET_GO) {
    const id = row[key];
    if (typeof id === 'string' && !(await exists(manager, table, id, workspaceId))) {
      row[key] = null;
      if (relation) row[relation] = undefined;
    }
  }
  if (typeof row.payeeId === 'string') {
    const payeeId = await payeeNow(manager, workspaceId, row.payeeId);
    if (payeeId !== row.payeeId) {
      row.payeeId = payeeId;
      row.payee = undefined;
    }
  }
  return row;
}
