import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntitySubscriberInterface, RemoveEvent } from 'typeorm';
import { Workspace } from '../../entities/workspace.entity';
import { WorkspaceMember } from '../../entities/workspace-member.entity';

/**
 * `users.last_workspace_id` has no foreign key: a deleted workspace, or one the
 * user was removed from, stayed there and every sign-in opened it into 403s
 * (#1388). It is cleared in the same transaction as the delete. Sign-in also
 * checks the membership, which covers rows written before this existed.
 */
@Injectable()
export class LastWorkspaceSubscriber implements EntitySubscriberInterface {
  constructor(@InjectDataSource() dataSource: DataSource) {
    dataSource.subscribers.push(this);
  }

  async afterRemove(event: RemoveEvent<unknown>): Promise<void> {
    if (event.metadata.target === Workspace && event.entityId) {
      await event.manager.query(
        'UPDATE users SET last_workspace_id = NULL WHERE last_workspace_id = $1',
        [event.entityId],
      );
    } else if (event.metadata.target === WorkspaceMember && event.entity) {
      const { userId, workspaceId } = event.entity as WorkspaceMember;
      await event.manager.query(
        'UPDATE users SET last_workspace_id = NULL WHERE id = $1 AND last_workspace_id = $2',
        [userId, workspaceId],
      );
    }
  }
}
