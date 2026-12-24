import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { FileStorageService } from '../../common/services/file-storage.service';
import { visibleTags } from '../../common/utils/tag-privacy.util';
import { redactPrivateRows } from '../../common/utils/transaction-privacy.util';
import { FilePermission, SharedLink, Statement, Tag, Transaction } from '../../entities';
import { withholdDescriptors } from '../statements/document-visibility';
import { hideMixedTotals } from '../statements/helpers/mixed-totals';
import type { StorageViewFilters } from './interfaces/storage-view-filters.interface';
import { StorageAccessService } from './storage-access.service';
import { fileAccessOf } from './storage-file-role.util';

const getErrorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** The storage file list and one file's details, as the caller may see them. */
@Injectable()
export class StorageFilesQueryService {
  constructor(
    @InjectRepository(Statement)
    private readonly statementRepository: Repository<Statement>,
    @InjectRepository(FilePermission)
    private readonly filePermissionRepository: Repository<FilePermission>,
    @InjectRepository(SharedLink)
    private readonly sharedLinkRepository: Repository<SharedLink>,
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    private readonly fileStorageService: FileStorageService,
    private readonly storageAccess: StorageAccessService,
  ) {}

  /**
   * Get all files (statements) of the current workspace
   */
  async getStorageFiles(userId: string, workspaceId: string, filters?: StorageViewFilters) {
    try {
      // Scoped on the workspace the caller has open (the request header), not on
      // the user's own `workspaceId`: that is only the workspace they registered
      // with, so it showed the same files in every workspace they switched to.
      const ownedStatements = await this.statementRepository
        .createQueryBuilder('statement')
        .leftJoinAndSelect('statement.category', 'category')
        .leftJoinAndSelect('statement.user', 'owner')
        .leftJoinAndSelect('statement.folder', 'folder')
        .leftJoinAndSelect('statement.tags', 'tags')
        .where('statement.workspaceId = :workspaceId', { workspaceId })
        .orderBy('statement.createdAt', 'DESC')
        .distinct(true)
        .getMany();

      // Get all statements shared with user (if permissions table exists)
      let sharedPermissions: FilePermission[] = [];
      try {
        sharedPermissions = await this.filePermissionRepository.find({
          where: {
            userId,
            isActive: true,
          },
          relations: {
            statement: {
              category: true,
              user: true,
              folder: true,
              tags: true,
            },
          },
        });
      } catch (error) {
        // If permissions table doesn't exist yet, just use empty array
        console.warn('File permissions table may not exist yet:', getErrorMessage(error));
      }

      // A file is only ever shared with members of its own workspace, so the
      // ones from other workspaces belong to those workspaces' lists.
      const sharedStatements = sharedPermissions
        .map(perm => perm.statement)
        .filter(stmt => stmt !== null && stmt.workspaceId === workspaceId);

      // Combine and deduplicate
      const allStatements = [...ownedStatements];
      const ownedIds = new Set(ownedStatements.map(s => s.id));

      for (const sharedStmt of sharedStatements) {
        if (!ownedIds.has(sharedStmt.id)) {
          allStatements.push(sharedStmt);
        }
      }

      // Enrich with permissions info
      const workspaceRole = await this.storageAccess.findMembership(workspaceId, userId);
      // Another member's private tags are not shown, nor filtered on.
      for (const statement of allStatements) {
        statement.tags = visibleTags(statement.tags, workspaceRole?.id ?? null);
      }

      const statementsWithFileData = this.fileStorageService.getStatementsWithFileData
        ? await this.fileStorageService.getStatementsWithFileData(allStatements.map(s => s.id))
        : new Set<string>();

      // One read of the links for the whole list; the grants are already at hand.
      const grants = new Map(sharedPermissions.map(perm => [perm.statementId, perm]));
      const sharedLinkCounts = await this.countSharedLinks(allStatements.map(s => s.id));

      const enrichedStatements = await Promise.all(
        allStatements.map(async statement => {
          const isOwner = statement.userId === userId;
          const isWorkspacePeer = statement.workspaceId === workspaceId;
          const permission = grants.get(statement.id) ?? null;
          const sharedLinks = sharedLinkCounts.get(statement.id) ?? 0;

          const access = fileAccessOf({
            isUploader: isOwner,
            membership: isWorkspacePeer ? workspaceRole : null,
            grant: permission,
          });
          const permissionType = access.role;
          const canReshare = access.canShare;

          const fileAvailability = this.fileStorageService.buildAvailability
            ? this.fileStorageService.buildAvailability(
                this.fileStorageService.isOnDisk(statement.filePath),
                statementsWithFileData.has(statement.id),
              )
            : this.fileStorageService.getFileAvailability
              ? await this.fileStorageService.getFileAvailability({
                  id: statement.id,
                  filePath: statement.filePath,
                })
              : { onDisk: false, inDb: false, status: 'unknown' };

          return {
            ...statement,
            isOwner,
            permissionType,
            canReshare,
            sharedLinksCount: sharedLinks,
            fileAvailability,
            hasFileOnDisk: fileAvailability.onDisk,
            hasFileInDb: fileAvailability.inDb,
          };
        }),
      );

      await hideMixedTotals(this.statementRepository.manager, workspaceId, enrichedStatements);
      const viewer = workspaceRole?.id ?? null;
      await withholdDescriptors(this.statementRepository, workspaceId, enrichedStatements, viewer);

      let filtered = enrichedStatements;
      const deletedFilter = filters?.deleted ?? 'exclude';
      if (deletedFilter === 'only') {
        filtered = filtered.filter(s => Boolean(s.deletedAt));
      } else if (deletedFilter !== 'include') {
        filtered = filtered.filter(s => !s.deletedAt);
      }

      if (filters?.scope === 'mine') {
        filtered = filtered.filter(s => s.userId === userId);
      } else if (filters?.scope === 'shared') {
        filtered = filtered.filter(s => s.userId !== userId);
      }

      if (filters?.bankName) {
        filtered = filtered.filter(s => s.bankName && s.bankName === filters.bankName);
      }

      if (filters?.folderId !== undefined) {
        filtered = filtered.filter(s => (s.folderId || null) === (filters.folderId || null));
      }

      if (filters?.availability) {
        filtered = filtered.filter(s => {
          const status = s.fileAvailability?.status || s.fileAvailability;
          if (filters.availability === 'both') {
            return status === 'both';
          }
          return status === filters.availability;
        });
      }

      if (filters?.search) {
        const q = filters.search.toLowerCase();
        filtered = filtered.filter(
          s =>
            (s.fileName || '').toLowerCase().includes(q) ||
            (s.accountNumber || '').toLowerCase().includes(q),
        );
      }

      if (filters?.tagIds?.length) {
        const tagSet = new Set(filters.tagIds);
        filtered = filtered.filter(
          s => Array.isArray(s.tags) && s.tags.some((t: Tag) => t && tagSet.has(t.id)),
        );
      }

      return filtered;
    } catch (error) {
      console.error('Error in getStorageFiles:', error);
      throw error;
    }
  }

  private async countSharedLinks(statementIds: string[]): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    if (statementIds.length === 0) return counts;
    try {
      const links = await this.sharedLinkRepository.find({
        where: { statementId: In(statementIds) },
        select: { statementId: true },
      });
      for (const { statementId } of links) {
        counts.set(statementId, (counts.get(statementId) ?? 0) + 1);
      }
    } catch (error) {
      console.warn('Storage tables may not exist yet:', getErrorMessage(error));
    }
    return counts;
  }

  /**
   * Get file details with transactions
   */
  async getFileDetails(statementId: string, userId: string) {
    const statement = await this.statementRepository.findOne({
      where: { id: statementId },
      relations: {
        category: true,
        user: true,
        folder: true,
        tags: true,
      },
    });

    if (!statement) {
      throw new NotFoundException(appError('STORAGE_FILE_NOT_FOUND'));
    }

    // Check if user has access
    await this.storageAccess.checkFileAccess(userId, statementId, 'view');

    // Get transactions
    const transactions = await this.transactionRepository.find({
      where: { statementId },
      order: { transactionDate: 'DESC' },
      relations: {
        category: true,
        branch: true,
        wallet: true,
        payee: true,
      },
    });
    // A payee is the workspace's own; one of another workspace is never shown. A
    // relation `where` would drop the row instead, so the join is checked here.
    for (const transaction of transactions) {
      if (transaction.payee && transaction.payee.workspaceId !== statement.workspaceId) {
        transaction.payee = null;
      }
    }

    // Get shared links
    const sharedLinks = await this.sharedLinkRepository.find({
      where: { statementId },
      order: { createdAt: 'DESC' },
    });

    // Get permissions
    const permissions = await this.filePermissionRepository.find({
      where: { statementId },
      relations: {
        user: true,
        grantedBy: true,
      },
    });

    const isOwner = statement.userId === userId;
    const userPermission = await this.storageAccess.getUserPermissionForStatement(
      userId,
      statementId,
    );
    const membership = await this.storageAccess.findMembership(statement.workspaceId, userId);
    // A private row reads as a placeholder to all but its owner, here as in the list.
    redactPrivateRows(transactions, membership?.id ?? null);
    // And another member's private tags are not shown at all.
    statement.tags = visibleTags(statement.tags, membership?.id ?? null);
    await hideMixedTotals(this.statementRepository.manager, statement.workspaceId, [statement]);

    const fileAvailability = await this.fileStorageService.getFileAvailability(statement);
    const access = fileAccessOf({ isUploader: isOwner, membership, grant: userPermission });

    return {
      statement,
      transactions,
      sharedLinks: sharedLinks.map(link => ({
        ...link,
        // Don't expose password hash
        password: link.password ? '******' : null,
      })),
      permissions,
      tags: statement.tags || [],
      isOwner,
      userPermission: access.role,
      canShare: access.canShare,
      canDownload: access.canDownload,
      fileAvailability,
      hasFileOnDisk: fileAvailability.onDisk,
      hasFileInDb: fileAvailability.inDb,
    };
  }
}
