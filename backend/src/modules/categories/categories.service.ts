import { CACHE_MANAGER } from '@nestjs/cache-manager';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Cache } from 'cache-manager';
import type { FindOptionsWhere, Repository } from 'typeorm';
import { toEnum } from '../../common/effect/to-enum';
import { withoutNulls } from '../../common/effect/without-nulls';
import { appError } from '../../common/errors/app-error';
import { ensureCanEdit } from '../../common/utils/ensure-can-edit.util';
import {
  assertCategoryTypeChangeable,
  assertNoTaxLockedTransactions,
} from '../../common/utils/tax-lock.util';
import type { CreateCategoryBody, UpdateCategoryBody } from '../../contracts';
import { Statement, Transaction, User, WorkspaceMember } from '../../entities';
import { ActorType, AuditAction, EntityType } from '../../entities/audit-event.entity';
import { Category, CategorySource, CategoryType, StoicClass } from '../../entities/category.entity';
import { AuditService } from '../audit/audit.service';
import type { CategoryChangedEvent } from '../notifications/events/notification-events';
import { categoryChangesOf } from './category-changes';
import { type CategoryUsage, mergeCategoryUsage } from './category-usage';
import { DEFAULT_SYSTEM_CATEGORIES } from './system-categories';

@Injectable()
export class CategoriesService {
  private readonly logger = new Logger(CategoriesService.name);

  constructor(
    @InjectRepository(Category)
    private categoryRepository: Repository<Category>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(WorkspaceMember)
    private readonly workspaceMemberRepository: Repository<WorkspaceMember>,
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    @InjectRepository(Statement)
    private readonly statementRepository: Repository<Statement>,
    @Inject(CACHE_MANAGER) private cacheManager: Cache,
    private readonly auditService: AuditService,
    private readonly eventEmitter?: EventEmitter2,
  ) {}

  private snapshotCategory(category: Category) {
    return {
      id: category.id,
      name: category.name,
      type: category.type,
      workspaceId: category.workspaceId,
      userId: category.userId,
      parentId: category.parentId,
      isSystem: category.isSystem,
      source: category.source,
      isEnabled: category.isEnabled,
      taxRelevant: category.taxRelevant,
      color: category.color,
      icon: category.icon,
      createdAt: category.createdAt,
      updatedAt: category.updatedAt,
    };
  }

  private async resolveActorName(userId: string): Promise<string> {
    const user = await this.userRepository.findOne({
      where: { id: userId },
      select: {
        name: true,
        email: true,
      },
    });
    return user?.name || user?.email || 'User';
  }

  private async ensureCanEditCategories(workspaceId: string, userId: string): Promise<void> {
    await ensureCanEdit(
      this.workspaceMemberRepository,
      workspaceId,
      userId,
      'canEditCategories',
      'CATEGORIES_EDIT_FORBIDDEN',
    );
  }

  async create(
    workspaceId: string,
    userId: string,
    createDto: CreateCategoryBody,
  ): Promise<Category> {
    await this.ensureCanEditCategories(workspaceId, userId);
    const type = toEnum(CategoryType, createDto.type);
    // Check for duplicate name
    const existing = await this.categoryRepository.findOne({
      where: { workspaceId, name: createDto.name, type },
    });

    if (existing) {
      throw new ConflictException(appError('CATEGORY_NAME_TAKEN'));
    }
    await this.assertParentInWorkspace(workspaceId, createDto.parentId);

    const category = this.categoryRepository.create({
      workspaceId,
      userId,
      ...withoutNulls(createDto),
      type,
      stoicClass: toEnum(StoicClass, createDto.stoicClass),
      isSystem: false,
      source: CategorySource.USER,
      isEnabled: createDto.isEnabled ?? true,
    });

    const saved = await this.categoryRepository.save(category);
    await this.invalidateCache(workspaceId);

    // Audit: track category creation.
    await this.auditService.createEvent({
      workspaceId,
      actorType: ActorType.USER,
      actorId: userId,
      entityType: EntityType.CATEGORY,
      entityId: saved.id,
      action: AuditAction.CREATE,
      diff: { before: null, after: saved },
      meta: {
        parentId: saved.parentId ?? null,
      },
    });

    this.eventEmitter?.emit('category.changed', {
      workspaceId,
      actorId: userId,
      actorName: await this.resolveActorName(userId),
      action: 'created',
      categoryId: saved.id,
      categoryName: saved.name,
    } satisfies CategoryChangedEvent);

    return saved;
  }

  async findAll(workspaceId: string, type?: CategoryType): Promise<Category[]> {
    const where: FindOptionsWhere<Category> = { workspaceId };
    if (type) {
      where.type = type;
    }

    const cacheKey = `categories:${workspaceId}:${type || 'all'}`;
    const cached = await this.cacheManager.get<Category[]>(cacheKey);
    if (cached) {
      return cached;
    }

    const categories = await this.categoryRepository.find({
      where,
      relations: {
        children: true,
        parent: true,
      },
      order: { name: 'ASC' },
    });

    await this.cacheManager.set(cacheKey, categories, 3600000); // 1 hour
    return categories;
  }

  /** The parent comes from the request: another workspace's category is "not found". */
  private async assertParentInWorkspace(
    workspaceId: string,
    parentId: string | null | undefined,
  ): Promise<void> {
    if (!parentId) return;
    const parent = await this.categoryRepository.findOne({ where: { id: parentId, workspaceId } });
    if (!parent) throw new NotFoundException(appError('CATEGORY_PARENT_NOT_FOUND'));
  }

  async findOne(id: string, workspaceId: string): Promise<Category> {
    const category = await this.categoryRepository.findOne({
      where: { id, workspaceId },
      relations: {
        children: true,
        parent: true,
      },
    });

    if (!category) {
      throw new NotFoundException(appError('CATEGORY_NOT_FOUND'));
    }

    return category;
  }

  async getWorkspaceCategoryUsageCounts(
    workspaceId: string,
  ): Promise<Record<string, CategoryUsage>> {
    const [transactionsRaw, statementsRaw] = await Promise.all([
      this.transactionRepository
        .createQueryBuilder('transaction')
        .select('transaction.categoryId', 'categoryId')
        .addSelect('COUNT(transaction.id)', 'count')
        // A date column: formatted in SQL so no time zone shifts the day.
        .addSelect("TO_CHAR(MAX(transaction.transactionDate), 'YYYY-MM-DD')", 'lastUsedAt')
        // Every row of the workspace, a receipt's or a cash payment's too.
        .where('transaction.workspaceId = :workspaceId', { workspaceId })
        .andWhere('transaction.categoryId IS NOT NULL')
        .groupBy('transaction.categoryId')
        .getRawMany(),
      this.statementRepository
        .createQueryBuilder('statement')
        .select('statement.categoryId', 'categoryId')
        .addSelect('COUNT(statement.id)', 'count')
        .where('statement.workspaceId = :workspaceId', { workspaceId })
        .andWhere('statement.categoryId IS NOT NULL')
        .groupBy('statement.categoryId')
        .getRawMany(),
    ]);

    return mergeCategoryUsage(transactionsRaw, statementsRaw);
  }

  async getCategoryUsageCount(
    categoryId: string,
    workspaceId: string,
  ): Promise<{ transactions: number; statements: number; total: number }> {
    await this.findOne(categoryId, workspaceId);

    const [transactions, statements] = await Promise.all([
      this.transactionRepository
        .createQueryBuilder('transaction')
        .where('transaction.categoryId = :categoryId', { categoryId })
        .andWhere('transaction.workspaceId = :workspaceId', { workspaceId })
        .getCount(),
      this.statementRepository.count({
        where: { categoryId, workspaceId },
      }),
    ]);

    return {
      transactions,
      statements,
      total: transactions + statements,
    };
  }

  async update(
    id: string,
    workspaceId: string,
    userId: string,
    updateDto: UpdateCategoryBody,
  ): Promise<Category> {
    await this.ensureCanEditCategories(workspaceId, userId);
    const category = await this.findOne(id, workspaceId);
    const before = this.snapshotCategory(category);

    if (category.isSystem) {
      // A system category's name and shape are fixed, but whether it is on and
      // how the user judges its spending are theirs to decide.
      const nonToggleUpdates = Object.entries(updateDto).filter(
        ([key, value]) =>
          key !== 'isEnabled' &&
          key !== 'stoicClass' &&
          key !== 'helpsOthers' &&
          key !== 'taxRelevant' &&
          value !== undefined,
      );

      if (nonToggleUpdates.length > 0) {
        throw new ForbiddenException(appError('CATEGORY_SYSTEM_READ_ONLY'));
      }
    }

    // Check for duplicate name if name is being changed
    if (updateDto.name && updateDto.name !== category.name) {
      const existing = await this.categoryRepository.findOne({
        where: { workspaceId, name: updateDto.name, type: category.type },
      });

      if (existing) {
        throw new ConflictException(appError('CATEGORY_NAME_TAKEN'));
      }
    }

    const changes = categoryChangesOf(updateDto);
    if (changes.type && changes.type !== category.type) {
      await assertCategoryTypeChangeable(this.transactionRepository, workspaceId, id);
    }

    if (changes.parentId) {
      if (changes.parentId === id) {
        throw new BadRequestException(appError('CATEGORY_OWN_PARENT'));
      }
      await this.assertParentInWorkspace(workspaceId, changes.parentId);
    }

    // A save that changes nothing (the editor re-submitting unchanged fields) is not an
    // event: logging it filled the audit log with identical "updated" rows.
    const changed = Object.entries(changes).some(
      ([key, value]) =>
        value !== undefined &&
        JSON.stringify(value) !== JSON.stringify(category[key as keyof Category] ?? null),
    );
    Object.assign(category, changes);
    const saved = await this.categoryRepository.save(category);
    await this.invalidateCache(workspaceId);
    const after = this.snapshotCategory(saved);

    const parentChanged = before.parentId !== saved.parentId;
    // Audit: track category updates with before/after diff.
    try {
      if (changed) {
        await this.auditService.createEvent({
          workspaceId,
          actorType: ActorType.USER,
          actorId: userId,
          entityType: EntityType.CATEGORY,
          entityId: saved.id,
          action: AuditAction.UPDATE,
          diff: { before, after },
          meta: parentChanged
            ? { parentChange: { from: before.parentId ?? null, to: saved.parentId ?? null } }
            : undefined,
          isUndoable: true,
        });
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Audit event failed for category ${saved.id}: ${message}`);
    }

    this.eventEmitter?.emit('category.changed', {
      workspaceId,
      actorId: userId,
      actorName: await this.resolveActorName(userId),
      action: 'updated',
      categoryId: saved.id,
      categoryName: saved.name,
    } satisfies CategoryChangedEvent);

    return saved;
  }

  async remove(id: string, workspaceId: string, userId: string): Promise<void> {
    await this.ensureCanEditCategories(workspaceId, userId);
    const category = await this.findOne(id, workspaceId);

    if (category.isSystem) {
      throw new ForbiddenException(appError('CATEGORY_SYSTEM_UNDELETABLE'));
    }
    // Deleting the category would clear it on rows a filed return was built from.
    await assertNoTaxLockedTransactions(this.transactionRepository, {
      categoryId: category.id,
      workspaceId,
    });

    await this.categoryRepository.remove(category);
    await this.invalidateCache(workspaceId);

    // Audit: track category deletion for potential rollback.
    await this.auditService.createEvent({
      workspaceId,
      actorType: ActorType.USER,
      actorId: userId,
      entityType: EntityType.CATEGORY,
      // `remove` clears the entity's id: the event had none, and every delete was a 400.
      entityId: id,
      action: AuditAction.DELETE,
      diff: { before: category, after: null },
      meta: {
        parentId: category.parentId ?? null,
      },
      isUndoable: true,
    });

    this.eventEmitter?.emit('category.changed', {
      workspaceId,
      actorId: userId,
      actorName: await this.resolveActorName(userId),
      action: 'deleted',
      categoryId: id,
      categoryName: category.name,
    } satisfies CategoryChangedEvent);
  }

  async createSystemCategories(workspaceId: string, userId?: string): Promise<void> {
    for (const { key, name, type } of DEFAULT_SYSTEM_CATEGORIES) {
      const existing =
        (await this.categoryRepository.findOne({ where: { workspaceId, systemKey: key } })) ??
        (await this.categoryRepository.findOne({ where: { workspaceId, name, type } }));

      if (existing && !existing.systemKey) {
        // The user's own "Groceries" takes the role instead of a second one.
        await this.categoryRepository.update({ id: existing.id, workspaceId }, { systemKey: key });
      } else if (!existing) {
        const category = this.categoryRepository.create({
          workspaceId,
          userId,
          name,
          type,
          systemKey: key,
          isSystem: true,
          source: CategorySource.SYSTEM,
          isEnabled: true,
        });
        await this.categoryRepository.save(category);
      }
    }
    await this.invalidateCache(workspaceId);
  }

  private async invalidateCache(workspaceId: string): Promise<void> {
    await this.cacheManager.del(`categories:${workspaceId}:all`);
    await this.cacheManager.del(`categories:${workspaceId}:${CategoryType.INCOME}`);
    await this.cacheManager.del(`categories:${workspaceId}:${CategoryType.EXPENSE}`);
  }
}
