import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, IsNull, type Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import type { CreateFolderBody, StorageViewBody, UpdateFolderBody } from '../../contracts';
import { Folder, Statement, StorageView, Tag } from '../../entities';
import { StatementsService } from '../statements/statements.service';
import { findVisibleTags, tagViewerOf } from '../tags/visible-tags';
import { StorageAccessService } from './storage-access.service';

/** A folder name as two names are compared: one Unicode form, no outer spaces, any case. */
const folderNameKey = (name: string): string => name.normalize('NFC').trim().toLocaleLowerCase();

/** Folders, moving a file between them, and saved views of the file list. */
@Injectable()
export class StorageFoldersService {
  constructor(
    @InjectRepository(Folder)
    private readonly folderRepository: Repository<Folder>,
    @InjectRepository(Tag)
    private readonly tagRepository: Repository<Tag>,
    @InjectRepository(Statement)
    private readonly statementRepository: Repository<Statement>,
    @InjectRepository(StorageView)
    private readonly storageViewRepository: Repository<StorageView>,
    private readonly statementsService: StatementsService,
    private readonly storageAccess: StorageAccessService,
  ) {}

  // Folders are the caller's own plus the workspace-wide ones (no owner), matched
  // with IsNull(): TypeORM drops a plain `null` from `where`, so `{ userId: null }`
  // never listed the workspace-wide folders, and `{ id, userId: null }` matched
  // any tenant's folder by id alone.
  private folderScope(workspaceId: string, userId: string, id?: string) {
    const byId = id ? { id } : {};
    return [
      { ...byId, workspaceId, userId },
      { ...byId, workspaceId, userId: IsNull() },
    ];
  }

  /**
   * Runs a folder write while no other folder write of the workspace runs:
   * the name check and the save below would otherwise race, and two requests
   * at once could both find a name free.
   */
  private async underFolderLock<T>(
    workspaceId: string,
    write: (folders: Repository<Folder>) => Promise<T>,
  ): Promise<T> {
    return await this.folderRepository.manager.transaction(async (manager: EntityManager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
        `storage-folders:${workspaceId}`,
      ]);
      return await write(manager.getRepository(Folder));
    });
  }

  /**
   * The name a folder may take, trimmed and in one Unicode form (NFC): never
   * empty, and never one another folder the caller sees already has (case
   * aside). A folder keeping its own name is not checked again, so one that
   * already had a twin from before can still be saved.
   */
  private async folderName(
    folders: Repository<Folder>,
    raw: string,
    workspaceId: string,
    userId: string,
    current?: Folder,
  ): Promise<string> {
    const name = raw.normalize('NFC').trim();
    if (!name) {
      throw new BadRequestException(appError('STORAGE_FOLDER_NAME_EMPTY'));
    }
    const key = folderNameKey(name);
    if (current && folderNameKey(current.name) === key) {
      return name;
    }
    const visible = await folders.find({
      where: this.folderScope(workspaceId, userId),
      select: { id: true, name: true },
    });
    if (visible.some(f => f.id !== current?.id && folderNameKey(f.name) === key)) {
      throw new ConflictException(appError('STORAGE_FOLDER_NAME_TAKEN'));
    }
    return name;
  }

  /**
   * The workspace's tag to file a folder under. Only a shared one: a folder
   * and its tag are shown to whoever sees the folder, so a private tag (the
   * caller's own; another member's reads as missing) is refused.
   */
  private async sharedTag(tagId: string, workspaceId: string, userId: string): Promise<Tag> {
    const viewer = await tagViewerOf(this.tagRepository.manager, workspaceId, userId);
    const [tag] = await findVisibleTags(this.tagRepository.manager, [tagId], workspaceId, viewer);
    if (!tag) {
      throw new NotFoundException(appError('STORAGE_TAG_NOT_FOUND'));
    }
    if (tag.ownerMemberId) {
      throw new BadRequestException(appError('TAG_PRIVATE_NOT_SHARED_HERE'));
    }
    return tag;
  }

  async createFolder(dto: CreateFolderBody, userId: string, workspaceId: string) {
    const tagId = dto.tagId === '' ? null : dto.tagId;
    const tag = tagId ? await this.sharedTag(tagId, workspaceId, userId) : null;
    return await this.underFolderLock(workspaceId, async folders => {
      const folder = folders.create({
        name: await this.folderName(folders, dto.name, workspaceId, userId),
        userId,
        workspaceId,
        tagId: tag?.id ?? null,
        tag,
      });
      return await folders.save(folder);
    });
  }

  async listFolders(userId: string, workspaceId: string) {
    return await this.folderRepository.find({
      where: this.folderScope(workspaceId, userId),
      order: { name: 'ASC' },
      relations: {
        tag: true,
      },
    });
  }

  async updateFolder(folderId: string, dto: UpdateFolderBody, userId: string, workspaceId: string) {
    const folder = await this.folderRepository.findOne({
      where: { id: folderId, userId, workspaceId },
    });
    if (!folder) {
      throw new NotFoundException(appError('STORAGE_FOLDER_NOT_FOUND'));
    }

    if (dto.tagId !== undefined) {
      const tagId = dto.tagId === '' ? null : dto.tagId;
      if (tagId) {
        const tag = await this.sharedTag(tagId, workspaceId, userId);
        folder.tagId = tag.id;
        folder.tag = tag;
      } else {
        folder.tagId = null;
        folder.tag = null;
      }
    }

    return await this.underFolderLock(workspaceId, async folders => {
      if (dto.name != null) {
        folder.name = await this.folderName(folders, dto.name, workspaceId, userId, folder);
      }
      return await folders.save(folder);
    });
  }

  async deleteFolder(folderId: string, userId: string, workspaceId: string, deleteFiles: boolean) {
    const folder = await this.folderRepository.findOne({
      where: { id: folderId, userId, workspaceId },
    });
    if (!folder) {
      throw new NotFoundException(appError('STORAGE_FOLDER_NOT_FOUND'));
    }

    const statements = await this.statementRepository.find({
      where: { folderId: folder.id },
    });

    for (const statement of statements) {
      await this.storageAccess.checkFileAccess(userId, statement.id, 'edit');
    }

    if (deleteFiles) {
      // Files already in the trash stay as they are: trashing them again
      // would restart their 30 days and announce a deletion again.
      for (const statement of statements.filter(item => !item.deletedAt)) {
        await this.statementsService.remove(statement.id, userId, statement.workspaceId);
      }
    } else if (statements.length > 0) {
      await this.statementRepository.update({ folderId: folder.id }, { folderId: null });
    }

    await this.folderRepository.remove(folder);
    return {
      deleted: true,
      filesDeleted: deleteFiles ? statements.length : 0,
    };
  }

  async moveFileToFolder(statementId: string, userId: string, folderId: string | null) {
    await this.storageAccess.checkFileAccess(userId, statementId, 'edit');
    const statement = await this.statementRepository.findOne({
      where: { id: statementId },
    });
    if (!statement) {
      throw new NotFoundException(appError('STORAGE_FILE_NOT_FOUND'));
    }

    let folder: Folder | null = null;
    if (folderId) {
      // Same scoping as listFolders, in the file's own workspace. An unscoped
      // lookup let a file be moved into another tenant's folder.
      folder = await this.folderRepository.findOne({
        where: this.folderScope(statement.workspaceId, userId, folderId),
      });
      if (!folder) {
        throw new NotFoundException(appError('STORAGE_FOLDER_NOT_FOUND'));
      }
    }

    statement.folderId = folder ? folder.id : null;
    // The folder alone: a full save would write back a trash made meanwhile.
    await this.statementRepository.update(
      { id: statement.id, workspaceId: statement.workspaceId },
      { folderId: statement.folderId },
    );
    return { folderId: statement.folderId };
  }

  async createView(dto: StorageViewBody, userId: string, workspaceId: string) {
    const view = this.storageViewRepository.create({
      name: dto.name,
      userId,
      workspaceId,
      filters: dto.filters || {},
    });
    return await this.storageViewRepository.save(view);
  }

  async listViews(workspaceId: string) {
    return await this.storageViewRepository.find({
      where: { workspaceId },
      order: { createdAt: 'DESC' },
    });
  }

  async deleteView(id: string, workspaceId: string) {
    const view = await this.storageViewRepository.findOne({
      where: { id, workspaceId },
    });
    if (!view) {
      throw new NotFoundException(appError('STORAGE_VIEW_NOT_FOUND'));
    }
    await this.storageViewRepository.remove(view);
    return { deleted: true };
  }
}
