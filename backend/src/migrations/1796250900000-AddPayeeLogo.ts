import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A payee's own logo: the picture someone uploaded for it, or the website whose
 * icon stands for it. Both optional; without them the payee keeps the mark of
 * a known brand or its first letter.
 */
export class AddPayeeLogo1796250900000 implements MigrationInterface {
  name = 'AddPayeeLogo1796250900000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "payees"
        ADD COLUMN "website" varchar(253),
        ADD COLUMN "logo_file" varchar(64)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "payees"
        DROP COLUMN "logo_file",
        DROP COLUMN "website"
    `);
  }
}
