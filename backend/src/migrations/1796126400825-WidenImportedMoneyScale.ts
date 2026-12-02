import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The money columns an imported amount lands in go from two decimals to four,
 * so a three-decimal currency (KWD, BHD, OMR, JOD, TND, IQD, LYD) is stored to
 * the fils (#1139). Thirteen whole digits stay, so no stored value changes.
 * Down rounds a third or fourth decimal back to cents.
 */
const COLUMNS: Record<string, string[]> = {
  transactions: ['debit', 'credit', 'amount', 'amount_foreign'],
  statements: ['total_debit', 'total_credit', 'balance_start', 'balance_end'],
  wallets: ['initial_balance'],
};

/**
 * Postgres will not retype a column a trigger names (the ledger, loan-interest
 * and opening-balance triggers do), so each table's own triggers are dropped
 * and put back exactly as the database defines them.
 */
async function retype(queryRunner: QueryRunner, type: string): Promise<void> {
  for (const [table, columns] of Object.entries(COLUMNS)) {
    const triggers: { name: string; definition: string }[] = await queryRunner.query(
      `SELECT tgname AS name, pg_get_triggerdef(oid) AS definition
         FROM pg_trigger WHERE tgrelid = $1::regclass AND NOT tgisinternal`,
      [`"${table}"`],
    );
    for (const { name } of triggers) {
      await queryRunner.query(`DROP TRIGGER "${name}" ON "${table}"`);
    }
    await queryRunner.query(
      `ALTER TABLE "${table}" ${columns
        .map(column => `ALTER COLUMN "${column}" TYPE numeric(${type})`)
        .join(', ')}`,
    );
    for (const { definition } of triggers) {
      await queryRunner.query(definition);
    }
  }
}

export class WidenImportedMoneyScale1796126400825 implements MigrationInterface {
  name = 'WidenImportedMoneyScale1796126400825';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await retype(queryRunner, '17,4');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await retype(queryRunner, '15,2');
  }
}
