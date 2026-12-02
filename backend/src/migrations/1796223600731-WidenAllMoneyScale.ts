import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The rest of the money columns a user's own amount lands in go from two
 * decimals to four, so a three-decimal currency (KWD, BHD, OMR, JOD, TND, IQD,
 * LYD) is kept to the fils everywhere, not only on the import path (#1216;
 * #1139 did the import path in `WidenImportedMoneyScale`). Thirteen whole
 * digits stay, so up changes no stored value and rounds none.
 *
 * Left at two decimals on purpose: invoices, credit notes and their lines
 * (statutory e-invoice formats work in cents) and crypto fiat values.
 *
 * Down rounds a third or fourth decimal back to the old scale.
 *
 * Journal lines already booked for a currency with more than two decimals hold
 * cents: their transactions, and every transaction of a workspace whose ledger
 * base currency is one of them (its base amounts are cents too), are marked for the ledger to book again (the
 * usual reversal pair, then the line at fils precision) on the next sync. No
 * value changes here; down leaves the flag, which is harmless.
 *
 * Locking: every retype rewrites its table under ACCESS EXCLUSIVE, about ten
 * seconds per million journal lines (measured once, on one box). Announce the
 * upgrade beforehand; the work is not batched.
 */
interface Column {
  name: string;
  /** The type the column had, for `down`. */
  old: string;
}

const money = (...names: string[]): Column[] => names.map(name => ({ name, old: '15,2' }));

const COLUMNS: Record<string, Column[]> = {
  journal_lines: money('debit', 'credit', 'base_debit', 'base_credit'),
  transactions: money('tax_amount', 'tax_net_amount', 'tax_notional_amount'),
  payables: money('amount', 'base_amount', 'paid_amount'),
  payable_payments: money('amount', 'fee_amount'),
  budgets: money('limit_amount'),
  goals: money('target_amount'),
  goal_contributions: money('amount'),
  goal_items: money('estimated_amount', 'actual_amount'),
  subscriptions: money('amount', 'realized_annual_savings'),
  subscription_charges: money('amount', 'expected_amount'),
  subscription_decisions: money('savings_amount'),
  wallets: money('credit_limit', 'balance_checked_amount'),
  loan_terms: money('principal'),
  tax_returns: money('output_tax', 'input_tax', 'net_payable'),
  tax_jurisdictions: money('registration_threshold'),
  receipts: [{ name: 'tax_amount', old: '10,2' }],
};

/**
 * Postgres will not retype a column a trigger names (the ledger's balance and
 * immutability triggers, the loan-interest and opening-balance ones, the
 * `verified_at` stamp on transactions), so each table's own triggers are
 * dropped and put back exactly as the database defines them.
 */
async function retype(queryRunner: QueryRunner, direction: 'up' | 'down'): Promise<void> {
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
        .map(
          column =>
            `ALTER COLUMN "${column.name}" TYPE numeric(${direction === 'up' ? '17,4' : column.old})`,
        )
        .join(', ')}`,
    );
    for (const { definition } of triggers) {
      await queryRunner.query(definition);
    }
  }
}

/** Currencies with more than two decimals (`minorUnitsOf` above 2). */
const WIDE_CURRENCIES = ['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND', 'CLF', 'UYW'];

export class WidenAllMoneyScale1796223600731 implements MigrationInterface {
  name = 'WidenAllMoneyScale1796223600731';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await retype(queryRunner, 'up');
    await queryRunner.query(
      `UPDATE "transactions"
          SET "ledger_dirty" = true, "ledger_error" = NULL, "ledger_attempted_at" = NULL
        WHERE upper("currency") = ANY($1)
           OR "workspace_id" IN (
                SELECT "id" FROM "workspaces" WHERE upper("ledger_base_currency") = ANY($1)
              )`,
      [WIDE_CURRENCIES],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await retype(queryRunner, 'down');
  }
}
