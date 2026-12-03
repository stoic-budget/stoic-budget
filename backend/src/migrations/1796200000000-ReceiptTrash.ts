import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Receipts get a trash (#649): a deleted receipt keeps its row, with the time it
 * was trashed and the audit events of the expense rows its delete took (undoing
 * them brings the expense back), and, while a restore runs, the time it claimed the
 * receipt (a crashed restore is re-claimable after a few minutes). Schema only, no
 * existing row changes.
 */
export class ReceiptTrash1796200000000 implements MigrationInterface {
  name = 'ReceiptTrash1796200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "receipts" ADD "deleted_at" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(`ALTER TABLE "receipts" ADD "trashed_expense_audit_ids" uuid array`);
    await queryRunner.query(`ALTER TABLE "receipts" ADD "restoring_at" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(
      `CREATE INDEX "IDX_receipts_workspace_deleted_at" ON "receipts" ("workspace_id", "deleted_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_receipts_workspace_deleted_at"`);
    await queryRunner.query(`ALTER TABLE "receipts" DROP COLUMN "restoring_at"`);
    await queryRunner.query(`ALTER TABLE "receipts" DROP COLUMN "trashed_expense_audit_ids"`);
    await queryRunner.query(`ALTER TABLE "receipts" DROP COLUMN "deleted_at"`);
  }
}
