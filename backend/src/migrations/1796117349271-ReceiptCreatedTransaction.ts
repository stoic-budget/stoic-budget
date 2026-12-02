import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Remembers whether approving a receipt booked its transaction or attached the
 * receipt to a row that already existed, so deleting the receipt takes only an
 * expense it booked itself (#649).
 *
 * Receipts approved before are filled in where the stored data proves it:
 * - a row on a statement (a bank row, a scan's own) was never booked by
 *   approval, which books a row of its own with no statement;
 * - a row with no statement created in the approval's own transaction, at
 *   most 5 seconds before its audit entry (it is milliseconds), was booked by
 *   it, unless the receipt's file was copied onto the row then: attaching
 *   does that, booking never does.
 * The rest stays null: deleting such a receipt asks about the expense. A
 * manual row typed shortly before the receipt was attached to it lands here.
 */
export class ReceiptCreatedTransaction1796117349271 implements MigrationInterface {
  name = 'ReceiptCreatedTransaction1796117349271';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "receipts" ADD "created_transaction" boolean`);
    await queryRunner.query(`
      UPDATE "receipts" r
      SET "created_transaction" = false
      FROM "transactions" t
      WHERE t."id" = r."transaction_id"
        AND t."workspace_id" = r."workspace_id"
        AND t."statement_id" IS NOT NULL
    `);
    await queryRunner.query(`
      UPDATE "receipts" r
      SET "created_transaction" = true
      FROM "transactions" t
      WHERE t."id" = r."transaction_id"
        AND t."workspace_id" = r."workspace_id"
        AND t."statement_id" IS NULL
        AND EXISTS (
          SELECT 1
          FROM "audit_events" a
          WHERE a."workspace_id" = r."workspace_id"
            AND a."entity_type" = 'receipt'
            AND a."entity_id" = r."id"
            AND a."action" = 'update'
            AND a."meta"->>'approved' = 'true'
            AND a."diff"->'after'->>'transactionId' = t."id"::text
            AND t."created_at" BETWEEN a."created_at" - interval '5 seconds' AND a."created_at"
            AND NOT EXISTS (
              SELECT 1
              FROM "transaction_attachments" f
              WHERE f."transaction_id" = t."id"
                AND f."workspace_id" = t."workspace_id"
                AND f."created_at" BETWEEN a."created_at" - interval '5 seconds' AND a."created_at"
            )
        )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "receipts" DROP COLUMN "created_transaction"`);
  }
}
