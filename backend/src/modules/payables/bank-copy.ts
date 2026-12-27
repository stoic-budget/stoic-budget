import type { EntityManager } from 'typeorm';
import { Transaction } from '../../entities/transaction.entity';
import { bankStatementSql } from '../ledger/moved-rows';
import { APPROVED_COPY } from '../transactions/helpers/approved-copy';

/** As at import (`ManualRowDuplicateService`): a bank row may post a few days off. */
const DAYS_APART = 3;

/**
 * The statement came first: its row of this money is already on the account the payment was just
 * booked to or moved to. It becomes the payment's suspected copy, as an import makes it, or the same
 * money counts twice. The amount alone cannot tell it from another purchase, so Review asks, about
 * an approved row too. Only a bank's statement, the same amount, side and currency, and a row
 * nothing else stands on.
 */
export async function flagBankCopy(
  manager: EntityManager,
  workspaceId: string,
  paymentRowId: string,
  /** The trail's record of the payment leaving this account: rows imported by then were answered. */
  leftBy: string | null = null,
): Promise<void> {
  const [copy]: Array<{ id: string; approved: boolean }> = await manager.query(
    `SELECT t."id", t."is_verified" AS "approved"
       FROM "transactions" paid
       JOIN "transactions" t ON t."workspace_id" = paid."workspace_id"
        AND t."wallet_id" = paid."wallet_id"
        AND upper(t."currency") = upper(paid."currency")
        AND t."transaction_type" = paid."transaction_type"
        AND coalesce(t."debit", 0) = coalesce(paid."debit", 0)
        AND coalesce(t."credit", 0) = coalesce(paid."credit", 0)
        AND abs(t."transaction_date" - paid."transaction_date") <= ${DAYS_APART}
       JOIN "statements" s ON s."id" = t."statement_id" AND s."deleted_at" IS NULL
        AND ${bankStatementSql('s')}
      WHERE paid."id" = $2 AND paid."workspace_id" = $1
        AND NOT t."is_duplicate" AND NOT t."is_pending" AND NOT t."tax_locked"
        AND t."transfer_pair_id" IS NULL AND t."split_group_id" IS NULL
        AND NOT EXISTS (SELECT 1 FROM "payable_payments" used WHERE used."transaction_id" = t."id")
        AND NOT EXISTS (SELECT 1 FROM "payables" p
                         WHERE p."linked_transaction_id" = t."id" AND p."deleted_at" IS NULL)
        -- One statement row per payment row.
        AND NOT EXISTS (SELECT 1 FROM "transactions" held
                         WHERE held."duplicate_of_id" = paid."id" AND held."is_duplicate")
        AND ($3::uuid IS NULL
             OR t."created_at" > (SELECT "created_at" FROM "audit_events" WHERE "id" = $3))
      ORDER BY abs(t."transaction_date" - paid."transaction_date"), t."id"
      LIMIT 1`,
    [workspaceId, paymentRowId, leftBy],
  );
  if (!copy) return;
  await manager.getRepository(Transaction).update(
    { id: copy.id, workspaceId },
    {
      isDuplicate: true,
      duplicateOfId: paymentRowId,
      duplicateMatchType: copy.approved ? APPROVED_COPY : 'manual_entry',
      isVerified: false,
    },
  );
}
