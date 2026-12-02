import * as fs from 'node:fs/promises';
import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type {
  DataSource,
  EntitySubscriberInterface,
  QueryRunner,
  RemoveEvent,
  TransactionCommitEvent,
  TransactionRollbackEvent,
} from 'typeorm';
import { Workspace } from '../../entities/workspace.entity';
import { VersionBlobStore } from '../versions/version-blob-store';
import {
  exportFiles,
  type OwnedFiles,
  orphanedFiles,
  ownedFiles,
  removeStoredFile,
} from './workspace-owned-files';

/**
 * A deleted workspace takes all its files with it (#642): the database cascade
 * removes the rows that name them, so statements, receipt photos, attachments,
 * pictures, reports, scheduled exports and the stored versions would stay on
 * disk for good. The names are read before the delete, and the files go only
 * after it commits, and only those nothing in another workspace still names
 * (a copy of a past version or a demo copy shares them).
 */
@Injectable()
export class WorkspaceFilesRemovalSubscriber implements EntitySubscriberInterface<Workspace> {
  private readonly logger = new Logger(WorkspaceFilesRemovalSubscriber.name);
  private readonly owned = new WeakMap<object, OwnedFiles>();
  private readonly queued = new WeakMap<QueryRunner, Array<() => Promise<void>>>();
  private readonly versions = new VersionBlobStore();

  constructor(@InjectDataSource() dataSource: DataSource) {
    dataSource.subscribers.push(this);
  }

  listenTo() {
    return Workspace;
  }

  async beforeRemove(event: RemoveEvent<Workspace>): Promise<void> {
    const workspace = event.entity;
    if (!workspace?.id) return;
    this.owned.set(
      workspace,
      await ownedFiles((sql, params) => event.manager.query(sql, params), workspace.id),
    );
  }

  async afterRemove(event: RemoveEvent<Workspace>): Promise<void> {
    const workspaceId = event.entityId as string | undefined;
    const owned = event.entity ? this.owned.get(event.entity) : undefined;
    if (!workspaceId) return;
    // The cascade has run: whatever still names a file belongs to another workspace.
    const orphaned = owned
      ? await orphanedFiles((sql, params) => event.manager.query(sql, params), owned)
      : [];
    this.defer(event.queryRunner, async () => {
      const exports = await exportFiles(owned?.exportSchedules ?? []);
      for (const file of [...orphaned, ...exports]) {
        await removeStoredFile(file).catch(error => this.warn(file, error));
      }
      for (const folder of owned?.folders ?? []) {
        await fs
          .rm(folder, { recursive: true, force: true })
          .catch(error => this.warn(folder, error));
      }
      await this.versions.removeWorkspace(workspaceId).catch(error => this.warn('versions', error));
    });
  }

  afterTransactionCommit(event: TransactionCommitEvent): void {
    const tasks = this.queued.get(event.queryRunner);
    this.queued.delete(event.queryRunner);
    for (const task of tasks ?? []) {
      void task();
    }
  }

  afterTransactionRollback(event: TransactionRollbackEvent): void {
    this.queued.delete(event.queryRunner);
  }

  /** After the commit; at once when the delete ran outside a transaction. */
  private defer(runner: QueryRunner | undefined, task: () => Promise<void>): void {
    if (runner?.isTransactionActive) {
      this.queued.set(runner, [...(this.queued.get(runner) ?? []), task]);
    } else {
      void task();
    }
  }

  private warn(what: string, error: unknown): void {
    this.logger.warn(`Deleted workspace: could not remove ${what}: ${String(error)}`);
  }
}
