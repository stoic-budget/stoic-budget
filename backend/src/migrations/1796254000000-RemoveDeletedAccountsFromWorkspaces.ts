import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A deleted account kept its memberships: a blank "?" row in Members, counted in the tab
 * and offered as the next owner (#1779, #1855). Account deletion now removes them, as
 * removing a member does; this removes the ones left from before. An owner's row stays:
 * taking it would leave its workspace with no owner row at all. So does the row of the
 * user a workspace names as its owner, whatever its role: a handover that failed half
 * way (#1855) left such rows, and removing a member refuses that row too.
 */
export class RemoveDeletedAccountsFromWorkspaces1796254000000 implements MigrationInterface {
  name = 'RemoveDeletedAccountsFromWorkspaces1796254000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM workspace_members m
       USING users u, workspaces w
       WHERE u.id = m.user_id AND u.deleted_at IS NOT NULL AND m.role <> 'owner'
         AND w.id = m.workspace_id AND w.owner_id <> m.user_id
    `);
  }

  public async down(): Promise<void> {
    // The rows named no one; there is nothing to put back.
  }
}
