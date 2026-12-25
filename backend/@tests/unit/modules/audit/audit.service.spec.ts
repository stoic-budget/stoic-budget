import {
  ActorType,
  AuditAction,
  AuditEvent,
  EntityType,
  Severity,
} from '@/entities/audit-event.entity';
import { runWithAuditActor } from '@/common/audit-actor.context';
import { User } from '@/entities/user.entity';
import { Workspace } from '@/entities/workspace.entity';
import { AuditDescriptionService } from '@/modules/audit/description/audit-description.service';
import { AuditService } from '@/modules/audit/audit.service';
import type { RollbackService } from '@/modules/audit/rollback/rollback.service';
import { periodDaysOfKey } from '@/modules/pay-period/pay-period-dates';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Repository } from 'typeorm';

function createRepoMock<T>() {
  return {
    create: vi.fn((data: Partial<T>) => data as T),
    save: vi.fn(async (data: Partial<T>) => data as T),
    findOne: vi.fn(),
    find: vi.fn(),
    createQueryBuilder: vi.fn(),
  } as unknown as Repository<T> & Record<string, any>;
}

describe('AuditService', () => {
  const auditEventRepository = createRepoMock<AuditEvent>();
  const userRepository = createRepoMock<User>();
  const workspaceRepository = createRepoMock<Workspace>();
  const rollbackService = { rollback: vi.fn() } as unknown as RollbackService;
  const descriptionService = new AuditDescriptionService();

  let service: AuditService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new AuditService(
      auditEventRepository as any,
      userRepository as any,
      workspaceRepository as any,
      rollbackService as any,
      descriptionService,
    );
  });

  it('createEvent requires entityId', async () => {
    await expect(
      service.createEvent({
        actorType: ActorType.USER,
        actorId: 'u1',
        entityType: EntityType.TRANSACTION,
        entityId: '',
        action: AuditAction.CREATE,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('createEvent resolves actorLabel from user when missing', async () => {
    userRepository.findOne = vi.fn(async () => ({
      id: 'u1',
      email: 'user@example.com',
    }));

    const event = await service.createEvent({
      actorType: ActorType.USER,
      actorId: 'u1',
      entityType: EntityType.TRANSACTION,
      entityId: 't1',
      action: AuditAction.CREATE,
      severity: Severity.INFO,
    });

    expect(auditEventRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        actorLabel: 'user@example.com',
        entityId: 't1',
      }),
    );
    expect(event).toBeDefined();
  });

  it('createEvent never offers undo for an entity type rollback cannot restore', async () => {
    await service.createEvent({
      actorType: ActorType.USER,
      actorId: 'u1',
      actorLabel: 'user@example.com',
      entityType: EntityType.PAYABLE,
      entityId: 'p1',
      action: AuditAction.UPDATE,
      isUndoable: true,
    });
    await service.createEvent({
      actorType: ActorType.USER,
      actorId: 'u1',
      actorLabel: 'user@example.com',
      entityType: EntityType.CATEGORY,
      entityId: 'c1',
      action: AuditAction.UPDATE,
    });

    expect(auditEventRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({ entityId: 'p1', isUndoable: false }),
    );
    expect(auditEventRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({ entityId: 'c1', isUndoable: true }),
    );
  });

  it('createEvent keeps a change made through an API key undoable, but not one marked final', async () => {
    const key = { actorType: ActorType.INTEGRATION, actorLabel: 'Example key' };
    const event = (entityId: string, isUndoable?: boolean) =>
      service.createEvent({
        actorType: ActorType.USER,
        actorId: 'u1',
        actorLabel: 'user@example.com',
        entityType: EntityType.TRANSACTION,
        entityId,
        action: AuditAction.UPDATE,
        isUndoable,
      });
    await runWithAuditActor(key, async () => {
      await event('edited');
      // A split audits itself as not undoable: the parts it inserted stay either way.
      await event('split', false);
    });

    expect(auditEventRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({ entityId: 'edited', isUndoable: true }),
    );
    expect(auditEventRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({ entityId: 'split', isUndoable: false }),
    );
  });

  it('createEvent generates a human-readable description when missing', async () => {
    userRepository.findOne = vi.fn(async () => ({
      id: 'u1',
      email: 'user@example.com',
    }));

    await service.createEvent({
      actorType: ActorType.USER,
      actorId: 'u1',
      entityType: EntityType.CUSTOM_TABLE,
      entityId: 'table-1',
      action: AuditAction.CREATE,
      diff: {
        before: null,
        after: { id: 'table-1', name: 'Fish Dream product table' },
      },
    });

    // The stored column keeps an English rendering; the locale-independent
    // descriptor rides along in meta for clients to translate.
    expect(auditEventRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        description: 'Created: table "Fish Dream product table"',
        meta: expect.objectContaining({
          auditDescription: {
            key: 'createNamed',
            params: { entity: EntityType.CUSTOM_TABLE, name: 'Fish Dream product table' },
          },
        }),
      }),
    );
  });

  it('createEvent preserves explicit description', async () => {
    userRepository.findOne = vi.fn(async () => ({
      id: 'u1',
      email: 'user@example.com',
    }));

    await service.createEvent({
      actorType: ActorType.USER,
      actorId: 'u1',
      entityType: EntityType.WORKSPACE,
      entityId: 'workspace-1',
      action: AuditAction.UPDATE,
      description: 'Переименован рабочий стол команды',
      diff: {
        before: { name: 'Old' },
        after: { name: 'New' },
      },
    });

    expect(auditEventRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        description: 'Переименован рабочий стол команды',
      }),
    );
  });

  it('createBatchEvents assigns batchId to all events', async () => {
    const createSpy = vi.spyOn(service, 'createEvent').mockResolvedValue({} as AuditEvent);

    const result = await service.createBatchEvents(
      [
        {
          actorType: ActorType.USER,
          actorId: 'u1',
          entityType: EntityType.TRANSACTION,
          entityId: 't1',
          action: AuditAction.UPDATE,
        },
        {
          actorType: ActorType.USER,
          actorId: 'u1',
          entityType: EntityType.TRANSACTION,
          entityId: 't2',
          action: AuditAction.UPDATE,
        },
      ],
      'batch-1',
    );

    expect(result.batchId).toBe('batch-1');
    expect(createSpy).toHaveBeenCalledTimes(2);
    expect(createSpy).toHaveBeenCalledWith(expect.objectContaining({ batchId: 'batch-1' }));
  });

  it('findWorkspaceActivity keeps to the month asked for, and to every month without one', async () => {
    const qb = {
      leftJoinAndSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      take: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([]),
    };
    auditEventRepository.createQueryBuilder = vi.fn().mockReturnValue(qb);

    // Day 1, the default month: March as it always was.
    await service.findWorkspaceActivity('w1', 16, periodDaysOfKey(undefined, '2026-03'));

    expect(qb.andWhere).toHaveBeenCalledWith('event.createdAt >= :monthStart', {
      monthStart: new Date(2026, 2, 1),
    });
    expect(qb.andWhere).toHaveBeenCalledWith('event.createdAt < :monthEnd', {
      monthEnd: new Date(2026, 3, 1),
    });

    // A month starting on the 25th: "2026-03" runs 25 Feb to 24 Mar.
    qb.andWhere.mockClear();
    const day25 = { monthStart: { kind: 'day' as const, day: 25 } };
    await service.findWorkspaceActivity('w1', 16, periodDaysOfKey(day25, '2026-03'));
    expect(qb.andWhere).toHaveBeenCalledWith('event.createdAt >= :monthStart', {
      monthStart: new Date(2026, 1, 25),
    });
    expect(qb.andWhere).toHaveBeenCalledWith('event.createdAt < :monthEnd', {
      monthEnd: new Date(2026, 2, 25),
    });

    qb.andWhere.mockClear();
    await service.findWorkspaceActivity('w1', 16);

    expect(qb.andWhere).toHaveBeenCalledTimes(1);
  });

  it('findEvents applies filters and pagination', async () => {
    const qb = {
      leftJoinAndSelect: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      take: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getManyAndCount: vi.fn().mockResolvedValue([[], 0]),
    };
    auditEventRepository.createQueryBuilder = vi.fn().mockReturnValue(qb);

    const result = await service.findEvents({
      workspaceId: 'w1',
      entityType: EntityType.TRANSACTION,
      actorType: ActorType.USER,
      actorId: 'u1',
      batchId: 'batch-1',
      action: AuditAction.UPDATE,
      actorLabel: 'admin@example.com',
      severity: Severity.WARN,
      dateFrom: '2025-01-01',
      dateTo: '2025-01-02',
      page: 2,
      limit: 10,
    });

    expect(qb.andWhere).toHaveBeenCalledWith('event.workspaceId = :workspaceId', {
      workspaceId: 'w1',
    });
    expect(qb.andWhere).toHaveBeenCalledWith('event.entityType = :entityType', {
      entityType: EntityType.TRANSACTION,
    });
    expect(qb.andWhere).toHaveBeenCalledWith('event.actorType = :actorType', {
      actorType: ActorType.USER,
    });
    expect(qb.andWhere).toHaveBeenCalledWith('event.actorId = :actorId', { actorId: 'u1' });
    expect(qb.andWhere).toHaveBeenCalledWith('event.batchId = :batchId', { batchId: 'batch-1' });
    expect(qb.andWhere).toHaveBeenCalledWith('event.action = :action', {
      action: AuditAction.UPDATE,
    });
    expect(qb.andWhere).toHaveBeenCalledWith('event.actorLabel ILIKE :actorLabel', {
      actorLabel: '%admin@example.com%',
    });
    expect(qb.andWhere).toHaveBeenCalledWith('event.severity = :severity', {
      severity: Severity.WARN,
    });
    expect(qb.skip).toHaveBeenCalledWith(10);
    expect(qb.take).toHaveBeenCalledWith(10);
    expect(result).toEqual({ data: [], total: 0, page: 2, limit: 10 });
  });

  it('rollback creates rollback audit event on success', async () => {
    const event = {
      id: 'evt-1',
      workspaceId: 'ws-1',
      isUndoable: true,
      entityType: EntityType.TRANSACTION,
      entityId: 't1',
      action: AuditAction.UPDATE,
      diff: { before: { amount: 1 }, after: { amount: 2 } },
    } as AuditEvent;

    auditEventRepository.findOne = vi.fn(async () => event);
    auditEventRepository.save = vi.fn(async (data: any) => ({ id: 'rollback-1', ...data }));
    userRepository.findOne = vi.fn(async () => ({ id: 'u1', email: 'user@example.com' }));
    workspaceRepository.findOne = vi.fn(async () => ({ id: 'ws-1' }));
    rollbackService.rollback = vi.fn().mockResolvedValue({ success: true, message: 'ok' });

    const result = await service.rollback('evt-1', 'u1', 'ws-1');

    expect(auditEventRepository.findOne).toHaveBeenCalledWith({
      where: { id: 'evt-1', workspaceId: 'ws-1' },
    });
    expect(rollbackService.rollback).toHaveBeenCalledWith(event, 'u1');
    expect(auditEventRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AuditAction.ROLLBACK,
        meta: expect.objectContaining({ rollbackOf: 'evt-1' }),
      }),
    );
    expect(result.success).toBe(true);
  });

  it("rollback answers not found for another workspace's entry", async () => {
    auditEventRepository.findOne = vi.fn(async () => null);

    await expect(service.rollback('evt-1', 'u1', 'ws-2')).rejects.toThrow(NotFoundException);
    expect(rollbackService.rollback).not.toHaveBeenCalled();
  });
});
