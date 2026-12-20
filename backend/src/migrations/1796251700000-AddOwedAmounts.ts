import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * "Someone owes me for this expense": one row per expense with who owes it and
 * how much. Changes no existing row and no figure; the open amount is worked
 * out from the repayments already linked through `reimbursement_of_id`.
 */
export class AddOwedAmounts1796251700000 implements MigrationInterface {
  name = 'AddOwedAmounts1796251700000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "owed_amounts" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "workspace_id" uuid NOT NULL,
        "transaction_id" uuid NOT NULL,
        "person_name" varchar(120) NOT NULL,
        "amount" numeric(18,2) NOT NULL,
        "written_off_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_owed_amounts" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_owed_amounts_transaction" UNIQUE ("transaction_id"),
        CONSTRAINT "CHK_owed_amounts_positive" CHECK ("amount" > 0),
        CONSTRAINT "FK_owed_amounts_transaction" FOREIGN KEY ("transaction_id")
          REFERENCES "transactions"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_owed_amounts_workspace" FOREIGN KEY ("workspace_id")
          REFERENCES "workspaces"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      'CREATE INDEX "IDX_owed_amounts_workspace" ON "owed_amounts" ("workspace_id")',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "owed_amounts"');
  }
}
