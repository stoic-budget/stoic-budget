import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { getAuditActor } from '../../common/audit-actor.context';
import { appError } from '../../common/errors/app-error';
import { normalizePagination } from '../../common/utils/pagination.util';
import { ACCOUNT_KEYS, recordWithoutKeys } from '../../common/utils/sensitive-keys.util';
import {
  ActorType,
  AuditAction,
  AuditEvent,
  type AuditEventDiff,
  EntityType,
  Severity,
} from '../../entities/audit-event.entity';
import { User } from '../../entities/user.entity';
import { Workspace } from '../../entities/workspace.entity';
import { resolveActorLabel } from './audit-actor-label';
import { deleteExpiredAuditEvents } from './audit-retention';
import { announceRollback, reversedDiff } from './audit-rolled-back.event';
import { isUndoable } from './audit-undoable';
import {
  AuditDescriptionService,
  renderAuditDescriptionEnglish,
} from './description/audit-description.service';
import type {
  AuditEventFilter,
  CreateAuditEventDto,
  RollbackResult,
} from './interfaces/audit-event.interface';
import { RollbackService } from './rollback/rollback.service';
import { rollbackFailed } from './rollback/undo-transaction-delete';
import { rollbackDeleteWithin } from './rollback-delete-within';
import { queryWorkspaceActivity, type WorkspaceActivityEntry } from './workspace-activity';

const AUDIT_RETENTION_YEARS = 1;

/**
 * A before/after snapshot as the trail keeps it: entity rows come with their
 * relations, and a joined account (Telegram ids, last login, token
 * version) or a file's path and bytes are not what an audit reader may see.
 * Rollback restores only the keys a snapshot has, so nothing it needs is lost.
 */
function snapshotForTrail(diff: AuditEventDiff | null | undefined): AuditEventDiff | null {
  if (!diff) return null;
  if (Array.isArray(diff)) return diff;
  return {
    before: diff.before === null ? null : recordWithoutKeys(diff.before, ACCOUNT_KEYS),
    after: diff.after === null ? null : recordWithoutKeys(diff.after, ACCOUNT_KEYS),
  };
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(
    @InjectRepository(AuditEvent)
    private readonly auditEventRepository: Repository<AuditEvent>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Workspace)
    private readonly workspaceRepository: Repository<Workspace>,
    private readonly rollbackService: RollbackService,
    private readonly descriptionService: AuditDescriptionService,
    private readonly eventEmitter?: EventEmitter2,
  ) {
    if (rollbackService) {
      rollbackService.auditWriter = this;
    }
  }

  async createEvent(dto: CreateAuditEventDto, manager?: EntityManager): Promise<AuditEvent> {
    if (!dto.entityId) {
      throw new BadRequestException(appError('AUDIT_ENTITY_ID_REQUIRED'));
    }

    if (dto.workspaceId) {
      // Through the caller's transaction when it has one: a lookup on another pool
      // connection while it is open can starve the pool (parallel deletes wait on it).
      const workspace = await (
        manager?.getRepository(Workspace) ?? this.workspaceRepository
      ).findOne({
        where: { id: dto.workspaceId },
        select: {
          id: true,
        },
      });
      if (!workspace) {
        throw new BadRequestException(appError('AUDIT_WORKSPACE_NOT_FOUND'));
      }
    }

    // An API key or the assistant signs everything written in its request,
    // wherever the event is emitted; and what they changed can always be undone
    // where rollback knows the entity.
    const actor = getAuditActor();
    if (actor && dto.actorType === ActorType.USER) {
      dto = {
        ...dto,
        actorType: actor.actorType,
        actorLabel: actor.actorLabel,
        meta: { ...(dto.meta ?? {}), ...(actor.meta ?? {}), onBehalfOfUserId: dto.actorId ?? null },
        // A change its writer marked final (a split, a write-back) stays final.
        isUndoable: dto.isUndoable ?? RollbackService.supports(dto.entityType),
      };
    }
    const actorLabel = await resolveActorLabel(
      dto,
      manager?.getRepository(User) ?? this.userRepository,
    );
    const undoable = isUndoable(dto.action, dto.entityType, dto.isUndoable);
    // A caller-supplied description wins; otherwise emit a locale-independent
    // descriptor for clients and an English rendering for the stored column.
    const customDescription = dto.description?.trim();
    const descriptor = customDescription ? null : this.descriptionService.generate(dto);
    const description = descriptor ? renderAuditDescriptionEnglish(descriptor) : customDescription;
    const meta = descriptor
      ? { ...(dto.meta ?? {}), auditDescription: descriptor }
      : (dto.meta ?? null);

    const event = this.auditEventRepository.create({
      workspaceId: dto.workspaceId ?? null,
      actorType: dto.actorType,
      actorId: dto.actorId ?? null,
      actorLabel,
      entityType: dto.entityType,
      entityId: dto.entityId,
      action: dto.action,
      description,
      diff: snapshotForTrail(dto.diff),
      meta,
      batchId: dto.batchId ?? null,
      severity: dto.severity ?? Severity.INFO,
      isUndoable: undoable,
    });

    return (manager?.getRepository(AuditEvent) ?? this.auditEventRepository).save(event);
  }

  async createBatchEvents(
    events: CreateAuditEventDto[],
    batchId?: string,
  ): Promise<{ batchId: string; events: AuditEvent[] }> {
    const resolvedBatchId = batchId || randomUUID();
    const created: AuditEvent[] = [];

    for (const event of events) {
      // Audit: persist each event under a shared batch id.
      const saved = await this.createEvent({
        ...event,
        batchId: resolvedBatchId,
      });
      created.push(saved);
    }

    return { batchId: resolvedBatchId, events: created };
  }

  async findEvents(filter: AuditEventFilter): Promise<{
    data: AuditEvent[];
    total: number;
    page: number;
    limit: number;
  }> {
    const { page, limit, skip } = normalizePagination(filter, { defaultLimit: 50, maxLimit: 200 });

    const qb = this.auditEventRepository
      .createQueryBuilder('event')
      .leftJoinAndSelect('event.actor', 'actor')
      .orderBy('event.createdAt', 'DESC')
      .skip(skip)
      .take(limit);

    if (filter.workspaceId) {
      qb.andWhere('event.workspaceId = :workspaceId', { workspaceId: filter.workspaceId });
    }

    if (filter.entityType) {
      qb.andWhere('event.entityType = :entityType', { entityType: filter.entityType });
    }

    if (filter.entityId) {
      qb.andWhere('event.entityId = :entityId', { entityId: filter.entityId });
    }

    if (filter.actorType) {
      qb.andWhere('event.actorType = :actorType', { actorType: filter.actorType });
    }

    if (filter.actorId) {
      qb.andWhere('event.actorId = :actorId', { actorId: filter.actorId });
    }

    if (filter.action) {
      qb.andWhere('event.action = :action', { action: filter.action });
    }

    if (filter.actorLabel) {
      qb.andWhere('event.actorLabel ILIKE :actorLabel', {
        actorLabel: `%${filter.actorLabel}%`,
      });
    }

    if (filter.batchId) {
      qb.andWhere('event.batchId = :batchId', { batchId: filter.batchId });
    }

    if (filter.severity) {
      qb.andWhere('event.severity = :severity', { severity: filter.severity });
    }

    if (filter.dateFrom) {
      qb.andWhere('event.createdAt >= :dateFrom', {
        dateFrom: new Date(filter.dateFrom),
      });
    }

    if (filter.dateTo) {
      qb.andWhere('event.createdAt <= :dateTo', { dateTo: new Date(filter.dateTo) });
    }

    const [data, total] = await qb.getManyAndCount();

    return { data, total, page, limit };
  }

  /**
   * The household's own feed: who touched the money lately.
   *
   * Narrower than `findEvents` on purpose — it answers "did you change this?",
   * not "what happened on this account", so it never reaches the events that
   * only the owner should see. With `period` (the workspace's month, as days),
   * only that month's.
   */
  async findWorkspaceActivity(
    workspaceId: string,
    limit = 20,
    period?: { from: string; until: string },
  ): Promise<WorkspaceActivityEntry[]> {
    return queryWorkspaceActivity(this.auditEventRepository, workspaceId, limit, period);
  }

  async findEventById(id: string, workspaceId?: string): Promise<AuditEvent | null> {
    const qb = this.auditEventRepository
      .createQueryBuilder('event')
      .leftJoinAndSelect('event.actor', 'actor')
      .where('event.id = :id', { id });

    if (workspaceId) {
      qb.andWhere('event.workspaceId = :workspaceId', { workspaceId });
    }

    const event = await qb.getOne();

    if (workspaceId && event && event.workspaceId !== workspaceId) {
      throw new BadRequestException(appError('AUDIT_EVENT_OUT_OF_SCOPE'));
    }

    return event;
  }

  async findEventsByEntity(
    entityType: EntityType,
    entityId: string,
    workspaceId?: string,
  ): Promise<AuditEvent[]> {
    const qb = this.auditEventRepository
      .createQueryBuilder('event')
      .where('event.entityType = :entityType', { entityType })
      .andWhere('event.entityId = :entityId', { entityId })
      .orderBy('event.createdAt', 'DESC');

    if (workspaceId) {
      qb.andWhere('event.workspaceId = :workspaceId', { workspaceId });
    }

    return qb.getMany();
  }

  async findEventsByBatch(batchId: string, workspaceId?: string): Promise<AuditEvent[]> {
    const qb = this.auditEventRepository
      .createQueryBuilder('event')
      .where('event.batchId = :batchId', { batchId })
      .orderBy('event.createdAt', 'DESC');

    if (workspaceId) {
      qb.andWhere('event.workspaceId = :workspaceId', { workspaceId });
    }

    return qb.getMany();
  }

  async rollback(eventId: string, userId: string, workspaceId: string): Promise<RollbackResult> {
    // Another workspace's entry, or one outside any workspace, is not found here.
    const event = await this.auditEventRepository.findOne({ where: { id: eventId, workspaceId } });

    if (!event) {
      throw new NotFoundException(appError('AUDIT_EVENT_NOT_FOUND'));
    }

    if (!event.isUndoable) {
      throw new BadRequestException(appError('AUDIT_EVENT_NOT_UNDOABLE'));
    }

    const rollbackResult = await this.rollbackService.rollback(event, userId);

    if (!rollbackResult.success) {
      // Nothing to put back from (no snapshot, an unknown kind): plain words, logged.
      throw rollbackFailed(this.logger, new Error(rollbackResult.message));
    }

    // Listeners bring derived state up to date (a table's formulas and cache).
    await announceRollback(this.eventEmitter, event);

    // Audit: record rollback action referencing the original event.
    const rollbackEvent = await this.createEvent({
      workspaceId: event.workspaceId,
      actorType: ActorType.USER,
      actorId: userId,
      entityType: event.entityType,
      entityId: event.entityId,
      action: AuditAction.ROLLBACK,
      diff: reversedDiff(event.diff),
      meta: {
        rollbackOf: event.id,
        originalAction: event.action,
        recordedAsEdit: rollbackResult.recordedAsEdit,
      },
      severity: Severity.INFO,
      isUndoable: false,
    });

    return {
      success: true,
      message: rollbackResult.message,
      eventId: rollbackEvent.id,
    };
  }

  /** `rollback` of a transaction's delete inside the caller's transaction (see `rollbackDeleteWithin`). */
  rollbackDeleteWithin(
    manager: EntityManager,
    eventId: string,
    userId: string,
    workspaceId: string,
  ) {
    const { rollbackService, eventEmitter } = this;
    const createEvent = this.createEvent.bind(this);
    return rollbackDeleteWithin(
      { rollbackService, eventEmitter, createEvent },
      manager,
      eventId,
      userId,
      workspaceId,
    );
  }

  /**
   * Audit events had no expiry and grew forever. A year keeps them useful for
   * "who changed this" questions without carrying every row from day one.
   */
  @Cron(CronExpression.EVERY_DAY_AT_4AM)
  async cleanupOldAuditEvents(): Promise<void> {
    const cutoff = new Date();
    cutoff.setFullYear(cutoff.getFullYear() - AUDIT_RETENTION_YEARS);

    const result = await deleteExpiredAuditEvents(this.auditEventRepository, cutoff);

    if ((result.affected ?? 0) > 0) {
      this.logger.log(`Deleted ${result.affected} audit events older than ${cutoff.toISOString()}`);
    }
  }
}
