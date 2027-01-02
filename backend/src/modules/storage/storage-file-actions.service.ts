import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, In, type Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { ensureCanEdit } from '../../common/utils/ensure-can-edit.util';
import { withHiddenTags } from '../../common/utils/tag-privacy.util';
import {
  assertRepaymentsUnlocked,
  assertRowsRemovable,
  plainTaxLock,
} from '../../common/utils/tax-lock.util';
import { canReadPrivate } from '../../common/utils/transaction-privacy.util';
import { Category, Statement, Tag, Transaction, WorkspaceMember } from '../../entities';
import { lockStatements } from '../statements/helpers/statement-totals';
import { writeTrashState } from '../statements/helpers/trash-state';
import { StatementsService } from '../statements/statements.service';
import { tagView } from '../tags/tag-view';
import { findVisibleTags, tagViewerOf } from '../tags/visible-tags';
import { lockRestore } from '../transactions/helpers/restore-look-alikes';
import { memberIdOf } from '../transactions/helpers/split-guards';
import {
  setAsideStatementRows,
  takeBackStatementRows,
} from '../transactions/helpers/take-back-rows';
import { TransactionsService } from '../transactions/transactions.service';
import { purgeFromTrash } from './purge-from-trash';
import { StorageAccessService } from './storage-access.service';
import { buildStorageCategoryWhere } from './storage-category-scope.util';

/** A file's category and tags, the trash, and the same actions over many files. */
@Injectable()
export class StorageFileActionsService {
  constructor(
    @InjectRepository(Statement)
    private readonly statementRepository: Repository<Statement>,
    @InjectRepository(Category)
    private readonly categoryRepository: Repository<Category>,
    @InjectRepository(Tag)
    private readonly tagRepository: Repository<Tag>,
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    private readonly statementsService: StatementsService,
    private readonly storageAccess: StorageAccessService,
    @InjectRepository(WorkspaceMember)
    private readonly memberRepository: Repository<WorkspaceMember>,
    private readonly transactionsService: TransactionsService,
  ) {}

  /**
   * Update category for a statement (file)
   */
  async updateFileCategory(statementId: string, userId: string, categoryId: string | null) {
    await this.storageAccess.checkFileAccess(userId, statementId, 'edit');

    const statement = await this.statementRepository.findOne({
      where: { id: statementId },
      relations: {
        category: true,
      },
    });

    if (!statement) {
      throw new NotFoundException(appError('STORAGE_FILE_NOT_FOUND'));
    }

    let category: Category | null = null;
    if (categoryId) {
      category = await this.categoryRepository.findOne({
        where: buildStorageCategoryWhere(categoryId, statement.userId, statement.workspaceId),
      });

      if (!category) {
        throw new NotFoundException(appError('CATEGORY_NOT_FOUND'));
      }
    }

    // Read before the DB transaction opens: inside it, everything goes through its own
    // connection, or parallel picks use the pool up waiting for each other.
    const memberId = statement.workspaceId
      ? await memberIdOf(this.memberRepository, statement.workspaceId, userId)
      : null;
    // One DB transaction: a row changed and its statement left as it was cannot stay behind.
    const saved = await this.statementRepository.manager.transaction(async manager => {
      const picked = category ? category.id : null;
      await this.putOnOnlyRow(manager, statement, userId, memberId, picked);
      statement.categoryId = category ? category.id : null;
      statement.category = category;
      return manager.getRepository(Statement).save(statement);
    });

    // Only what changed: the whole row would hand out the server path and the file hash.
    return { id: saved.id, categoryId: saved.categoryId, category };
  }

  /**
   * A statement of one row is one purchase, and the list shows that row's
   * category: the one picked goes onto the row, through the same edit as from
   * the row itself (its checks, history and reports). A statement of several
   * rows keeps them as they are. The owner's private row stays in `Private`
   * for everyone; the pick is what it shows again once it is no longer hidden.
   */
  private async putOnOnlyRow(
    manager: EntityManager,
    statement: Statement,
    userId: string,
    memberId: string | null,
    categoryId: string | null,
  ) {
    if (!statement.workspaceId) return;
    const workspaceId = statement.workspaceId;
    const where = { workspaceId, statementId: statement.id };
    // The row, then the statement: the order every writer of a statement's rows
    // locks them in. Under the statement's lock no row can join it (a split
    // would need it too), so the count holds until the edit is saved.
    const rows = await manager
      .getRepository(Transaction)
      .find({ where, order: { id: 'ASC' }, take: 2, lock: { mode: 'pessimistic_write' } });
    await lockStatements(manager, workspaceId, [statement.id]);
    if (rows.length !== 1 || (await manager.count(Transaction, { where })) !== 1) return;
    const [row] = rows;
    if (row.isPrivate && canReadPrivate(row, memberId)) {
      await ensureCanEdit(
        manager.getRepository(WorkspaceMember),
        workspaceId,
        userId,
        'canEditStatements',
        'STATEMENTS_EDIT_FORBIDDEN',
      );
      await manager.update(
        Transaction,
        { id: row.id, workspaceId },
        { privateCategoryId: categoryId },
      );
      return;
    }
    if (row.categoryId === categoryId) return;
    const edit = { categoryId };
    const tx = manager.getRepository(Transaction);
    await this.transactionsService
      .update(row.id, workspaceId, userId, edit, null, memberId, tx)
      .catch(plainTaxLock);
  }

  async updateFileTags(statementId: string, userId: string, tagIds: string[]) {
    await this.storageAccess.checkFileAccess(userId, statementId, 'edit');
    const statement = await this.statementRepository.findOne({
      where: { id: statementId },
      relations: {
        tags: true,
      },
    });
    if (!statement) {
      throw new NotFoundException(appError('STORAGE_FILE_NOT_FOUND'));
    }

    // Ids from the request: only the file's own workspace's tags exist for it,
    // and of those only the ones this user may see.
    const manager = this.tagRepository.manager;
    const viewer = await tagViewerOf(manager, statement.workspaceId, userId);
    const uniqueTagIds = [...new Set(tagIds)];
    const tags = statement.workspaceId
      ? await findVisibleTags(manager, uniqueTagIds, statement.workspaceId, viewer)
      : [];
    if (tags.length !== uniqueTagIds.length) {
      throw new NotFoundException(appError('STORAGE_TAG_NOT_FOUND'));
    }
    // Another member's private tags on the file stay where they are.
    statement.tags = withHiddenTags(tags, statement.tags, viewer);
    const saved = await this.statementRepository.save(statement);
    return { ...saved, tags: tags.map(tagView) };
  }

  async moveFileToTrash(statementId: string, userId: string) {
    await this.storageAccess.checkFileAccess(userId, statementId, 'edit');
    const statement = await this.statementRepository.findOne({
      where: { id: statementId },
    });
    if (!statement) {
      throw new NotFoundException(appError('STORAGE_FILE_NOT_FOUND'));
    }
    if (statement.deletedAt) {
      return { status: 'already_trashed', deletedAt: statement.deletedAt };
    }
    statement.deletedAt = new Date();
    await this.statementRepository.manager.transaction(async manager => {
      await setAsideStatementRows(manager, statement.workspaceId, [statement.id]);
      await writeTrashState(manager, statement);
    });
    return { status: 'trashed', deletedAt: statement.deletedAt };
  }

  async restoreFileFromTrash(statementId: string, userId: string) {
    await this.storageAccess.checkFileAccess(userId, statementId, 'edit');
    const statement = await this.statementRepository.findOne({
      where: { id: statementId },
    });
    if (!statement) {
      throw new NotFoundException(appError('STORAGE_FILE_NOT_FOUND'));
    }
    if (!statement.deletedAt) {
      return { status: 'active' };
    }
    const trashedAt = new Map([[statement.id, statement.deletedAt]]);
    statement.deletedAt = null;
    const copies = await this.statementRepository.manager.transaction(async manager => {
      await lockRestore(manager, statement.workspaceId);
      await writeTrashState(manager, statement);
      return takeBackStatementRows(manager, statement.workspaceId, [statement.id], trashedAt);
    });
    return { status: 'restored', copies };
  }

  async deleteFilePermanently(statementId: string, userId: string) {
    await this.storageAccess.checkFileAccess(userId, statementId, 'edit');
    const statement = await this.statementRepository.findOne({
      where: { id: statementId },
    });
    if (!statement) {
      throw new NotFoundException(appError('STORAGE_FILE_NOT_FOUND'));
    }
    if (!statement.deletedAt) {
      throw new BadRequestException(appError('STORAGE_FILE_NOT_IN_TRASH'));
    }
    // Out of the trash for good: the rows and the file go (remove only trashes).
    await purgeFromTrash(this.statementsService, this.transactionRepository, [statement], userId);
    return { status: 'deleted' };
  }

  async bulkDelete(statementIds: string[], userId: string) {
    const uniqueIds = Array.from(new Set(statementIds));
    const statements = await this.statementRepository.findBy({
      id: In(uniqueIds),
    });

    if (!statements.length) {
      return { deleted: 0, missing: uniqueIds.length };
    }

    for (const st of statements) {
      await this.storageAccess.checkFileAccess(userId, st.id, 'edit');
    }

    // The same path as deleting one file: to the trash, audited, and refused
    // for rows on a filed tax return — checked for all first, so a refusal
    // leaves none trashed. Files already in the trash stay as they are.
    const toTrash = statements.filter(item => !item.deletedAt);
    if (toTrash.length) {
      const rows = { statementId: In(toTrash.map(st => st.id)) };
      await assertRowsRemovable(this.transactionRepository, rows);
      await assertRepaymentsUnlocked(this.transactionRepository, rows);
    }
    for (const st of toTrash) {
      await this.statementsService.remove(st.id, userId, st.workspaceId);
    }
    return {
      deleted: statements.length,
      missing: uniqueIds.length - statements.length,
    };
  }

  async bulkRestoreFromTrash(statementIds: string[], userId: string) {
    const uniqueIds = Array.from(new Set(statementIds));
    const statements = await this.statementRepository.findBy({
      id: In(uniqueIds),
    });

    if (!statements.length) {
      return { restored: 0, missing: uniqueIds.length };
    }

    for (const st of statements) {
      await this.storageAccess.checkFileAccess(userId, st.id, 'edit');
    }

    const restored = statements.filter(st => st.deletedAt);
    const restoreIds = restored.map(st => st.id);

    let copies = 0;
    if (restoreIds.length) {
      copies = await this.statementRepository.manager.transaction(async manager => {
        const workspaceIds = [...new Set(restored.map(st => st.workspaceId))].sort();
        for (const workspaceId of workspaceIds) await lockRestore(manager, workspaceId);
        await manager.getRepository(Statement).update({ id: In(restoreIds) }, { deletedAt: null });
        let flagged = 0;
        for (const workspaceId of workspaceIds) {
          const own = restored.filter(st => st.workspaceId === workspaceId);
          const trashedAt = new Map(own.map(st => [st.id, st.deletedAt as Date]));
          flagged += await takeBackStatementRows(
            manager,
            workspaceId,
            own.map(st => st.id),
            trashedAt,
          );
        }
        return flagged;
      });
    }

    return {
      restored: restoreIds.length,
      copies,
      missing: uniqueIds.length - statements.length,
      skipped: statements.length - restoreIds.length,
    };
  }

  async bulkDeleteFromTrash(statementIds: string[], userId: string) {
    const uniqueIds = Array.from(new Set(statementIds));
    const statements = await this.statementRepository.findBy({
      id: In(uniqueIds),
    });

    if (!statements.length) {
      return { deleted: 0, missing: uniqueIds.length };
    }

    for (const st of statements) {
      await this.storageAccess.checkFileAccess(userId, st.id, 'edit');
    }

    const deletable = statements.filter(st => st.deletedAt);
    await purgeFromTrash(this.statementsService, this.transactionRepository, deletable, userId);
    return {
      deleted: deletable.length,
      missing: uniqueIds.length - statements.length,
      skipped: statements.length - deletable.length,
    };
  }

  async bulkDownload(statementIds: string[], userId: string) {
    const uniqueIds = Array.from(new Set(statementIds));
    const statements = await this.statementRepository.findBy({
      id: In(uniqueIds),
    });
    const allowed: { id: string; downloadUrl: string }[] = [];
    for (const st of statements) {
      try {
        await this.storageAccess.checkFileAccess(userId, st.id, 'download');
        const base =
          process.env.API_BASE_URL || process.env.BACKEND_URL || 'http://localhost:3001/api/v1';
        allowed.push({
          id: st.id,
          downloadUrl: `${base}/storage/files/${st.id}/download`,
        });
      } catch {
        // skip not allowed
      }
    }
    return {
      files: allowed,
      requested: uniqueIds.length,
      allowed: allowed.length,
    };
  }
}
