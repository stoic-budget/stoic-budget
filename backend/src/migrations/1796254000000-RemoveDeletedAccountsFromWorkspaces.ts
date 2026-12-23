import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A deleted account kept its memberships: a blank "?" row in Members, counted in the tab
 * and offered as the next owner (#1779, #1855). Account deletion now removes them, as
 * removing a member does; this removes the ones left from before. An owner's row stays:
 * taking it would leave its workspace with no owner row at all.
 */
export class RemoveDeletedAccountsFromWorkspaces1796254000000 implements MigrationInterface {
  name = 'RemoveDeletedAccountsFromWorkspaces1796254000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM workspace_members m
       USING users u
       WHERE u.id = m.user_id AND u.deleted_at IS NOT NULL AND m.role <> 'owner'
    `);
  }

  public async down(): Promise<void> {
    // The rows named no one; there is nothing to put back.
  }
}
