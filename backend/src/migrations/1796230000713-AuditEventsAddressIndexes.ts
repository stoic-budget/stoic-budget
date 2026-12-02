import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Forgetting an account redacts its address in `audit_events` (#1213), found by
 * `meta.userId` (member events) or by the old address (invitation events). Both
 * are expression lookups into jsonb, so without an index each deletion scans the
 * whole trail. Partial: only rows that carry an address are indexed.
 * Plain CREATE INDEX (a migration runs in a transaction): it blocks writes to the
 * table for the build, which is short next to the table's size.
 */
export class AuditEventsAddressIndexes1796230000713 implements MigrationInterface {
  name = 'AuditEventsAddressIndexes1796230000713';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_audit_events_meta_user_id"
        ON "audit_events" ((meta ->> 'userId')) WHERE meta ->> 'email' IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_audit_events_meta_email"
        ON "audit_events" ((lower(btrim(meta ->> 'email')))) WHERE meta ->> 'email' IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_audit_events_meta_email"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_audit_events_meta_user_id"`);
  }
}
