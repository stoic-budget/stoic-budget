import type { Mock } from 'vitest';
import { Statement } from '@/entities/statement.entity';
import { Transaction } from '@/entities/transaction.entity';
import { NotificationCategory, NotificationSeverity, NotificationType } from '@/entities/notification.entity';
import {
  Payable,
  PayableDirection,
  PayableSource,
  PayableStatus,
} from '@/entities/payable.entity';
import { PayablePayment } from '@/entities/payable-payment.entity';
import { Tag } from '@/entities/tag.entity';
import { Workspace } from '@/entities/workspace.entity';
import { ExchangeRatesService } from '@/modules/exchange-rates/exchange-rates.service';
import { NotificationsService } from '@/modules/notifications/notifications.service';
import { PayablesExportService } from '@/modules/payables/payables-export.service';
import { PayablesService } from '@/modules/payables/payables.service';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { IsNull, type Repository } from 'typeorm';
import { workspaceCurrencyProvider } from '../../../helpers/workspace-currency-stub';

function createRepositoryMock<T extends object>() {
  const repository: any = {
    create: vi.fn((data: Partial<T>) => data as T),
    save: vi.fn(async (data: Partial<T>) => data as T),
    find: vi.fn(),
    findOne: vi.fn(),
    softRemove: vi.fn(async (data: Partial<T>) => data as T),
    createQueryBuilder: vi.fn(),
  };
  // markAsPaid locks the row in a transaction and writes the payment log;
  // route both back to the same mocks. `find` defaults to empty so a bill with
  // no payments reads as unpaid rather than throwing.
  repository.manager = {
    // Tag lookups (tags/visible-tags.ts) read through the manager.
    getRepository: () => repository,
    transaction: vi.fn(async (work: (manager: unknown) => Promise<unknown>) =>
      work({
        getRepository: () => ({
          findOneOrFail: (...args: unknown[]) => repository.findOne(...args),
          findOne: (...args: unknown[]) => repository.findOne(...args),
          exists: async (...args: unknown[]) => Boolean(await repository.findOne(...args)),
          find: async (...args: unknown[]) => (await repository.find(...args)) ?? [],
          create: (...args: unknown[]) => repository.create(...args),
          save: (...args: unknown[]) => repository.save(...args),
          update: vi.fn(),
          delete: vi.fn(),
        }),
        // The day of the bank row a payment stands on (payment-day.ts).
        query: vi.fn(async () => [{ day: '2026-01-15' }]),
      }),
    ),
  };
  return repository as Repository<T>;
}

describe('PayablesService', () => {
  let testingModule: TestingModule;
  let service: PayablesService;
  let payableRepository: Repository<Payable>;
  let paymentRepository: Repository<PayablePayment>;
  let notificationsService: { createForWorkspaceMembers: Mock };
  let exportService: { exportPayables: Mock };
  let transactionRepository: Repository<Transaction>;
  let statementRepository: Repository<Statement>;
  let workspaceRepository: Repository<Workspace>;
  let tagRepository: Repository<Tag>;
  let exchangeRatesService: { getRateOrNull: Mock };

  const transactionEntity = {
    id: 'tx-1',
    workspaceId: 'workspace-1',
  } as Transaction;

  const statementEntity = {
    id: 'statement-1',
    workspaceId: 'workspace-1',
  } as Statement;

  const payableEntity = {
    id: 'payable-1',
    workspaceId: 'workspace-1',
    createdById: 'user-1',
    vendor: 'Acme LLC',
    amount: 1000,
    currency: 'KZT',
    dueDate: new Date('2026-03-20T00:00:00.000Z'),
    status: PayableStatus.TO_PAY,
    linkedTransactionId: null,
    source: PayableSource.MANUAL,
    isRecurring: false,
    comment: 'March invoice',
    statementId: null,
    createdAt: new Date('2026-03-01T10:00:00.000Z'),
    updatedAt: new Date('2026-03-01T10:00:00.000Z'),
    deletedAt: null,
  } as Payable;

  beforeAll(async () => {
    testingModule = await Test.createTestingModule({
      providers: [
        PayablesService,
        workspaceCurrencyProvider(),
        {
          provide: getRepositoryToken(Payable),
          useValue: createRepositoryMock<Payable>(),
        },
        {
          provide: getRepositoryToken(PayablePayment),
          useValue: createRepositoryMock<PayablePayment>(),
        },
        {
          provide: getRepositoryToken(Transaction),
          useValue: createRepositoryMock<Transaction>(),
        },
        {
          provide: getRepositoryToken(Statement),
          useValue: createRepositoryMock<Statement>(),
        },
        {
          provide: getRepositoryToken(Workspace),
          useValue: createRepositoryMock<Workspace>(),
        },
        {
          provide: getRepositoryToken(Tag),
          useValue: createRepositoryMock<Tag>(),
        },
        {
          provide: ExchangeRatesService,
          useValue: {
            getRateOrNull: vi.fn(),
          },
        },
        {
          provide: NotificationsService,
          useValue: {
            createForWorkspaceMembers: vi.fn(),
          },
        },
        {
          provide: PayablesExportService,
          useValue: {
            exportPayables: vi.fn(),
          },
        },
      ],
    }).compile();

    service = testingModule.get(PayablesService);
    payableRepository = testingModule.get(getRepositoryToken(Payable));
    paymentRepository = testingModule.get(getRepositoryToken(PayablePayment));
    transactionRepository = testingModule.get(getRepositoryToken(Transaction));
    statementRepository = testingModule.get(getRepositoryToken(Statement));
    workspaceRepository = testingModule.get(getRepositoryToken(Workspace));
    tagRepository = testingModule.get(getRepositoryToken(Tag));
    exchangeRatesService = testingModule.get(ExchangeRatesService);
    notificationsService = testingModule.get(NotificationsService);
    exportService = testingModule.get(PayablesExportService);
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(workspaceRepository, 'findOne').mockResolvedValue({ currency: 'KZT' } as Workspace);
    exchangeRatesService.getRateOrNull.mockResolvedValue(1);
    // The list reads the tags of its page with `find`.
    vi.spyOn(payableRepository, 'find').mockResolvedValue([]);
    vi.spyOn(paymentRepository, 'find').mockResolvedValue([]);
  });

  afterAll(async () => {
    await testingModule.close();
  });

  describe('create', () => {
    it('creates a workspace-scoped payable with default status', async () => {
      vi.spyOn(transactionRepository, 'findOne').mockResolvedValue(null);
      vi.spyOn(statementRepository, 'findOne').mockResolvedValue(null);
      vi.spyOn(payableRepository, 'save').mockResolvedValue(payableEntity);

      const result = await service.create('workspace-1', 'user-1', {
        vendor: 'Acme LLC',
        amount: 1000,
        currency: 'KZT',
        dueDate: '2026-03-20',
        comment: 'March invoice',
      });

      expect(result).toEqual(payableEntity);
      expect(payableRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: 'workspace-1',
          createdById: 'user-1',
          status: PayableStatus.TO_PAY,
          source: PayableSource.MANUAL,
        }),
      );
    });

    it('attaches the workspace tags it is given', async () => {
      const travel = { id: 'tag-1', name: 'Travel', color: null } as Tag;
      vi.spyOn(tagRepository, 'find').mockResolvedValue([travel]);
      vi.spyOn(payableRepository, 'save').mockResolvedValue(payableEntity);

      await service.create('workspace-1', 'user-1', {
        vendor: 'Acme LLC',
        amount: 1000,
        tagIds: [travel.id, travel.id],
      });

      // A bill is the household's: only shared tags are looked up, never a private one.
      expect(tagRepository.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: [expect.objectContaining({ workspaceId: 'workspace-1', ownerMemberId: IsNull() })],
        }),
      );
      expect(payableRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ tags: [travel] }),
      );
    });

    it('refuses a tag that is not in the workspace', async () => {
      vi.spyOn(tagRepository, 'find').mockResolvedValue([]);

      await expect(
        service.create('workspace-1', 'user-1', {
          vendor: 'Acme LLC',
          amount: 1000,
          tagIds: ['tag-of-another-workspace'],
        }),
      ).rejects.toThrow(BadRequestException);
      expect(payableRepository.save).not.toHaveBeenCalled();
    });

    it('rejects linked transaction from another workspace', async () => {
      vi.spyOn(transactionRepository, 'findOne').mockResolvedValue(null);

      await expect(
        service.create('workspace-1', 'user-1', {
          vendor: 'Acme LLC',
          amount: 1000,
          linkedTransactionId: 'tx-1',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects statement from another workspace', async () => {
      vi.spyOn(statementRepository, 'findOne').mockResolvedValue(null);

      await expect(
        service.create('workspace-1', 'user-1', {
          vendor: 'Acme LLC',
          amount: 1000,
          statementId: 'statement-1',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('findAll', () => {
    it('returns filtered paginated payables and excludes archived by default', async () => {
      const queryBuilder = {
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        take: vi.fn().mockReturnThis(),
        getManyAndCount: vi.fn().mockResolvedValue([[payableEntity], 1]),
      };
      vi.spyOn(payableRepository, 'createQueryBuilder').mockReturnValue(queryBuilder as never);

      const result = await service.findAll('workspace-1', {
        status: PayableStatus.TO_PAY,
        page: 2,
        limit: 5,
      });

      expect(result).toEqual({
        data: [payableEntity],
        total: 1,
        page: 2,
        limit: 5,
        totalPages: 1,
      });
      expect(queryBuilder.where).toHaveBeenCalledWith('payable.workspaceId = :workspaceId', {
        workspaceId: 'workspace-1',
      });
      expect(queryBuilder.andWhere).toHaveBeenCalledWith('payable.status != :archivedStatus', {
        archivedStatus: PayableStatus.ARCHIVED,
      });
      // "To pay" leaves out a bill past its due date: its row reads overdue. It takes in one stored
      // overdue whose date moved later and has nothing paid: its row reads to pay (#1753).
      expect(queryBuilder.andWhere).toHaveBeenCalledWith(
        expect.stringMatching(
          /^\(payable\.status = 'to_pay'\s+OR \(payable\.status = 'overdue' AND COALESCE\(payable\.paid_amount, 0\) <= 0\)\) AND NOT \(/,
        ),
        { today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) },
      );
      expect(queryBuilder.skip).toHaveBeenCalledWith(5);
      expect(queryBuilder.take).toHaveBeenCalledWith(5);
    });

    it('defaults to payables and switches to receivables on request', async () => {
      const createQueryBuilder = () => ({
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        take: vi.fn().mockReturnThis(),
        getManyAndCount: vi.fn().mockResolvedValue([[payableEntity], 1]),
      });

      const defaultQuery = createQueryBuilder();
      vi.spyOn(payableRepository, 'createQueryBuilder').mockReturnValue(defaultQuery as never);
      await service.findAll('workspace-1', {});
      expect(defaultQuery.andWhere).toHaveBeenCalledWith('payable.direction = :direction', {
        direction: PayableDirection.PAYABLE,
      });

      const receivableQuery = createQueryBuilder();
      vi.spyOn(payableRepository, 'createQueryBuilder').mockReturnValue(receivableQuery as never);
      await service.findAll('workspace-1', { direction: PayableDirection.RECEIVABLE });
      expect(receivableQuery.andWhere).toHaveBeenCalledWith('payable.direction = :direction', {
        direction: PayableDirection.RECEIVABLE,
      });
    });

    it('narrows to a tag and answers each row with its tags', async () => {
      const travel = { id: 'tag-1', name: 'Travel', color: null } as Tag;
      const office = { id: 'tag-2', name: 'Office', color: '#336699' } as Tag;
      const queryBuilder = {
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        take: vi.fn().mockReturnThis(),
        getManyAndCount: vi.fn().mockResolvedValue([[{ ...payableEntity }], 1]),
      };
      vi.spyOn(payableRepository, 'createQueryBuilder').mockReturnValue(queryBuilder as never);
      vi
        .spyOn(payableRepository, 'find')
        .mockResolvedValue([{ id: payableEntity.id, tags: [travel, office] } as Payable]);

      const result = await service.findAll('workspace-1', { tagId: travel.id });

      expect(queryBuilder.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('payable_tags'),
        { tagId: travel.id },
      );
      expect(payableRepository.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ workspaceId: 'workspace-1' }),
        }),
      );
      // Sorted by name, like everywhere else tags are listed.
      expect(result.data[0].tags).toEqual([office, travel]);
    });

    it('searches both vendor and comment fields', async () => {
      const queryBuilder = {
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        take: vi.fn().mockReturnThis(),
        getManyAndCount: vi.fn().mockResolvedValue([[payableEntity], 1]),
      };
      vi.spyOn(payableRepository, 'createQueryBuilder').mockReturnValue(queryBuilder as never);

      await service.findAll('workspace-1', {
        search: 'office',
      });

      expect(queryBuilder.andWhere).toHaveBeenCalledWith(
        '(LOWER(payable.vendor) LIKE :search OR LOWER(COALESCE(payable.comment, \'\')) LIKE :search)',
        {
          search: '%office%',
        },
      );
    });
  });

  describe('findOne', () => {
    it('throws when payable is outside workspace', async () => {
      vi.spyOn(payableRepository, 'findOne').mockResolvedValue(null);

      await expect(service.findOne('payable-1', 'workspace-1')).rejects.toThrow(NotFoundException);
    });
  });

  describe('update', () => {
    it('updates an existing payable in the workspace', async () => {
      vi.spyOn(payableRepository, 'findOne').mockResolvedValue(payableEntity);
      vi.spyOn(transactionRepository, 'findOne').mockResolvedValue(null);
      vi.spyOn(statementRepository, 'findOne').mockResolvedValue(null);
      vi.spyOn(payableRepository, 'save').mockResolvedValue({
        ...payableEntity,
        vendor: 'New Vendor',
      });

      const result = await service.update('payable-1', 'workspace-1', 'user-1', {
        vendor: 'New Vendor',
      });

      expect(result.vendor).toBe('New Vendor');
    });

    it('replaces the tags only when a tag list is sent', async () => {
      const travel = { id: 'tag-1', name: 'Travel', color: null } as Tag;
      const office = { id: 'tag-2', name: 'Office', color: null } as Tag;
      vi.spyOn(payableRepository, 'findOne').mockResolvedValue({ ...payableEntity, tags: [travel] });
      vi.spyOn(tagRepository, 'find').mockResolvedValue([office]);

      await service.update('payable-1', 'workspace-1', 'user-1', { vendor: 'New Vendor' });
      expect(payableRepository.save).toHaveBeenLastCalledWith(
        expect.objectContaining({ tags: [travel] }),
      );

      vi.spyOn(payableRepository, 'findOne').mockResolvedValue({ ...payableEntity, tags: [travel] });
      await service.update('payable-1', 'workspace-1', 'user-1', { tagIds: [office.id] });
      const saved = (payableRepository.save as Mock).mock.lastCall[0];
      expect(saved.tags).toEqual([office]);
      expect(saved).not.toHaveProperty('tagIds');
    });

    // An open bill turns paid only through a payment (see the integration test);
    // a bill already paid keeps the day it was paid through later edits.
    it('preserves paidAt on later edits of a paid bill', async () => {
      const paidAt = new Date('2026-03-17T12:00:00.000Z');
      const existing = {
        ...payableEntity,
        status: PayableStatus.PAID,
        linkedTransactionId: 'tx-1',
        paidAt,
      } as Payable;
      const saveSpy = vi.spyOn(payableRepository, 'save');
      vi.spyOn(payableRepository, 'findOne').mockResolvedValue(existing);
      saveSpy.mockResolvedValue({ ...existing, comment: 'later edit' } as Payable);

      await service.update('payable-1', 'workspace-1', 'user-1', {
        status: PayableStatus.PAID,
        comment: 'later edit',
      });

      expect((saveSpy.mock.calls[0][0] as Payable).paidAt).toEqual(paidAt);
    });

    it('refuses to turn an open bill paid by an edit', async () => {
      vi.spyOn(payableRepository, 'findOne').mockResolvedValue({
        ...payableEntity,
        status: PayableStatus.TO_PAY,
        paidAt: null,
      } as Payable);
      const saveSpy = vi.spyOn(payableRepository, 'save');

      await expect(
        service.update('payable-1', 'workspace-1', 'user-1', { status: PayableStatus.PAID }),
      ).rejects.toThrow(BadRequestException);
      expect(saveSpy).not.toHaveBeenCalled();
    });

    it('clears paidAt when status changes away from paid', async () => {
      vi.spyOn(payableRepository, 'findOne').mockResolvedValue({
        ...payableEntity,
        status: PayableStatus.PAID,
        paidAt: new Date('2026-03-10T12:00:00.000Z'),
      } as Payable);
      const saveSpy = vi.spyOn(payableRepository, 'save').mockResolvedValue({
        ...payableEntity,
        status: PayableStatus.TO_PAY,
        paidAt: null,
      } as Payable);

      await service.update('payable-1', 'workspace-1', 'user-1', {
        status: PayableStatus.TO_PAY,
      });

      const saved = saveSpy.mock.calls[0][0] as Payable;
      expect(saved.paidAt).toBeNull();
    });

    it('a new due date earns a new due-soon reminder; the same date sent again keeps it (#1870)', async () => {
      const remindedAt = new Date('2026-03-17T08:00:00.000Z');
      const reminded = { ...payableEntity, dueSoonNotifiedAt: remindedAt } as Payable;
      const saveSpy = vi.spyOn(payableRepository, 'save');

      vi.spyOn(payableRepository, 'findOne').mockResolvedValue({ ...reminded });
      await service.update('payable-1', 'workspace-1', 'user-1', { dueDate: '2026-04-20' });
      expect((saveSpy.mock.lastCall?.[0] as Payable).dueSoonNotifiedAt).toBeNull();

      // The edit form sends the whole bill back: an unchanged day is no new reminder.
      vi.spyOn(payableRepository, 'findOne').mockResolvedValue({ ...reminded });
      await service.update('payable-1', 'workspace-1', 'user-1', {
        dueDate: '2026-03-20',
        comment: 'later edit',
      });
      expect((saveSpy.mock.lastCall?.[0] as Payable).dueSoonNotifiedAt).toEqual(remindedAt);
    });

    it('rejects cross-workspace linked transaction and statement on update', async () => {
      vi.spyOn(payableRepository, 'findOne').mockResolvedValue(payableEntity);
      vi.spyOn(transactionRepository, 'findOne').mockResolvedValue(null);

      await expect(
        service.update('payable-1', 'workspace-1', 'user-1', {
          linkedTransactionId: 'tx-1',
        }),
      ).rejects.toThrow(BadRequestException);

      vi.spyOn(transactionRepository, 'findOne').mockResolvedValue(transactionEntity);
      vi.spyOn(statementRepository, 'findOne').mockResolvedValue(null);

      await expect(
        service.update('payable-1', 'workspace-1', 'user-1', {
          statementId: 'statement-1',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('markAsPaid', () => {
    it('marks payable as paid, links transaction, and notifies workspace without manual audit event', async () => {
      vi.spyOn(transactionRepository, 'findOne').mockResolvedValue(transactionEntity);
      vi.spyOn(payableRepository, 'findOne').mockResolvedValue(payableEntity);
      vi.spyOn(payableRepository, 'save').mockResolvedValue({
        ...payableEntity,
        status: PayableStatus.PAID,
        linkedTransactionId: 'tx-1',
        paidAt: new Date('2026-03-17T12:00:00.000Z'),
      });
      vi.useFakeTimers().setSystemTime(new Date('2026-03-17T12:00:00.000Z'));

      const result = await service.markAsPaid('payable-1', 'workspace-1', 'user-1', {
        linkedTransactionId: 'tx-1',
      });

      expect(result.status).toBe(PayableStatus.PAID);
      expect(result.linkedTransactionId).toBe('tx-1');
      expect(result.paidAt).toEqual(new Date('2026-03-17T12:00:00.000Z'));
      expect(notificationsService.createForWorkspaceMembers).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: 'workspace-1',
          actorId: 'user-1',
          type: NotificationType.PAYABLE_MARKED_PAID,
          category: NotificationCategory.WORKSPACE_ACTIVITY,
          severity: NotificationSeverity.INFO,
        }),
      );
      vi.useRealTimers();
    });

    it('returns saved payable even if notification creation fails', async () => {
      vi.spyOn(transactionRepository, 'findOne').mockResolvedValue(transactionEntity);
      vi.spyOn(payableRepository, 'findOne').mockResolvedValue(payableEntity);
      vi.spyOn(payableRepository, 'save').mockResolvedValue({
        ...payableEntity,
        status: PayableStatus.PAID,
        linkedTransactionId: 'tx-1',
        paidAt: new Date('2026-03-17T12:00:00.000Z'),
      });
      notificationsService.createForWorkspaceMembers.mockRejectedValue(new Error('notify failed'));
      vi.useFakeTimers().setSystemTime(new Date('2026-03-17T12:00:00.000Z'));

      const result = await service.markAsPaid('payable-1', 'workspace-1', 'user-1', {
        linkedTransactionId: 'tx-1',
      });

      expect(result.status).toBe(PayableStatus.PAID);
      expect(result.paidAt).toEqual(new Date('2026-03-17T12:00:00.000Z'));
      vi.useRealTimers();
    });

    it('rejects linked transaction outside workspace when marking paid', async () => {
      vi.spyOn(payableRepository, 'findOne').mockResolvedValue(payableEntity);
      vi.spyOn(transactionRepository, 'findOne').mockResolvedValue(null);

      await expect(
        service.markAsPaid('payable-1', 'workspace-1', 'user-1', {
          linkedTransactionId: 'tx-1',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('findPaymentCandidates', () => {
    it('offers only confirmed transactions as the payment of a bill', async () => {
      vi.spyOn(payableRepository, 'findOne').mockResolvedValue(payableEntity);
      const query = vi.fn(async () => []);
      (transactionRepository as unknown as { query: Mock }).query = query;

      await service.findPaymentCandidates('payable-1', 'workspace-1');

      const [sql] = query.mock.calls[0] as unknown as [string];
      expect(sql).toContain('t.is_verified = true');
    });
  });

  describe('archive', () => {
    it('moves payable to archived status', async () => {
      vi.spyOn(payableRepository, 'findOne').mockResolvedValue({
        ...payableEntity,
        status: PayableStatus.PAID,
      });
      vi.spyOn(payableRepository, 'save').mockResolvedValue({
        ...payableEntity,
        status: PayableStatus.ARCHIVED,
      });

      const result = await service.archive('payable-1', 'workspace-1', 'user-1');

      expect(result.status).toBe(PayableStatus.ARCHIVED);
    });
  });

  describe('remove', () => {
    it('soft-removes a payable in the workspace', async () => {
      vi.spyOn(payableRepository, 'findOne').mockResolvedValue(payableEntity);

      await service.remove('payable-1', 'workspace-1', 'user-1');

      expect(payableRepository.softRemove).toHaveBeenCalledWith(payableEntity);
    });
  });

  describe('getSummary', () => {
    it('aggregates to-pay, overdue, due this week, and paid this month metrics', async () => {
      // Bills and workspace in one currency: this is about adding up, not converting.
      vi.spyOn(workspaceRepository, 'findOne').mockResolvedValue({ currency: 'USD' } as Workspace);
      const rows = [
        {
          id: 'payable-to-pay',
          status: PayableStatus.TO_PAY,
          dueDate: new Date('2026-03-20T00:00:00.000Z'),
          amount: 1000,
          paidAt: null,
          updatedAt: new Date('2026-03-01T10:00:00.000Z'),
        },
        {
          id: 'payable-overdue',
          status: PayableStatus.OVERDUE,
          dueDate: new Date('2026-03-10T00:00:00.000Z'),
          amount: 2000,
          paidAt: null,
          updatedAt: new Date('2026-03-01T10:00:00.000Z'),
        },
        {
          id: 'payable-paid',
          status: PayableStatus.PAID,
          dueDate: new Date('2026-03-18T00:00:00.000Z'),
          amount: 3000,
          paidAt: new Date('2026-03-05T10:00:00.000Z'),
          updatedAt: new Date('2026-03-06T10:00:00.000Z'),
        },
      ] as Payable[];
      vi.spyOn(payableRepository, 'find').mockResolvedValue(rows);
      vi.useFakeTimers().setSystemTime(new Date('2026-03-17T12:00:00.000Z'));

      const result = await service.getSummary('workspace-1');

      expect(result).toEqual({
        toPay: 1000,
        overdue: 2000,
        dueThisWeek: 1000,
        paidThisMonth: 3000,
        paidTotal: 3000,
        toPayCount: 1,
        overdueCount: 1,
        paidTotalCount: 1,
        dueThisWeekCount: 1,
        unbookedTotal: 0,
        unbookedCount: 0,
        overpaidTotal: 0,
        convertedCurrencies: [],
      });
      vi.useRealTimers();
    });

    it('converts summary amounts from payable currency into workspace currency', async () => {
      vi.spyOn(workspaceRepository, 'findOne').mockResolvedValue({ currency: 'USD' } as Workspace);
      vi
        .spyOn(payableRepository, 'find')
        .mockResolvedValue([
          {
            id: 'payable-kzt-paid',
            status: PayableStatus.PAID,
            dueDate: new Date('2026-03-18T00:00:00.000Z'),
            amount: 1000,
            currency: 'KZT',
            paidAt: new Date('2026-03-05T10:00:00.000Z'),
            updatedAt: new Date('2026-03-06T10:00:00.000Z'),
          },
          {
            id: 'payable-usd-to-pay',
            status: PayableStatus.TO_PAY,
            dueDate: new Date('2026-03-20T00:00:00.000Z'),
            amount: 10,
            currency: 'USD',
            paidAt: null,
            updatedAt: new Date('2026-03-01T10:00:00.000Z'),
          },
        ] as Payable[]);
      exchangeRatesService.getRateOrNull.mockResolvedValueOnce(0.002);
      vi.useFakeTimers().setSystemTime(new Date('2026-03-17T12:00:00.000Z'));

      const result = await service.getSummary('workspace-1');

      expect(result.toPay).toBe(10);
      expect(result.dueThisWeek).toBe(10);
      expect(result.paidThisMonth).toBe(2);
      expect(result.paidTotal).toBe(2);
      // What came in converts at the rate of the day it was paid, as the dashboard counts it.
      const [from, to, day, workspaceId] = exchangeRatesService.getRateOrNull.mock.calls[0];
      expect([from, to, workspaceId]).toEqual(['KZT', 'USD', 'workspace-1']);
      expect((day as Date).toISOString().slice(0, 10)).toBe('2026-03-05');
      vi.useRealTimers();
    });

    it('converts summary amounts in the reverse currency direction', async () => {
      vi.spyOn(workspaceRepository, 'findOne').mockResolvedValue({ currency: 'KZT' } as Workspace);
      vi.spyOn(payableRepository, 'find').mockResolvedValue([
        {
          id: 'payable-usd',
          status: PayableStatus.TO_PAY,
          dueDate: new Date('2026-03-20T00:00:00.000Z'),
          amount: 10,
          currency: 'USD',
          paidAt: null,
          updatedAt: new Date('2026-03-01T10:00:00.000Z'),
        },
      ] as Payable[]);
      exchangeRatesService.getRateOrNull.mockResolvedValueOnce(500);
      vi.useFakeTimers().setSystemTime(new Date('2026-03-17T12:00:00.000Z'));

      const result = await service.getSummary('workspace-1');

      expect(result.toPay).toBe(5000);
      expect(result.dueThisWeek).toBe(5000);
      expect(exchangeRatesService.getRateOrNull).toHaveBeenCalledWith('USD', 'KZT', undefined, 'workspace-1');
      vi.useRealTimers();
    });

    it('does not count paid items edited this month when paidAt is outside the month', async () => {
      const rows = [
        {
          id: 'payable-paid',
          status: PayableStatus.PAID,
          dueDate: new Date('2026-03-18T00:00:00.000Z'),
          amount: 3000,
          paidAt: new Date('2026-02-28T23:00:00.000Z'),
          updatedAt: new Date('2026-03-06T10:00:00.000Z'),
        },
      ] as Payable[];
      vi.spyOn(payableRepository, 'find').mockResolvedValue(rows);
      vi.useFakeTimers().setSystemTime(new Date('2026-03-17T12:00:00.000Z'));

      const result = await service.getSummary('workspace-1');

      expect(result.paidThisMonth).toBe(0);
      expect(result.paidTotal).toBe(3000);
      expect(result.paidTotalCount).toBe(1);
      vi.useRealTimers();
    });

    it('falls back to updatedAt for legacy paid items without paidAt', async () => {
      const rows = [
        {
          id: 'legacy-paid',
          status: PayableStatus.PAID,
          dueDate: new Date('2026-02-18T00:00:00.000Z'),
          amount: 2500,
          paidAt: null,
          updatedAt: new Date('2026-03-06T10:00:00.000Z'),
        },
      ] as Payable[];
      vi.spyOn(payableRepository, 'find').mockResolvedValue(rows);
      vi.useFakeTimers().setSystemTime(new Date('2026-03-17T12:00:00.000Z'));

      const result = await service.getSummary('workspace-1');

      expect(result.paidThisMonth).toBe(2500);
      expect(result.paidTotal).toBe(2500);
      expect(result.paidTotalCount).toBe(1);
      vi.useRealTimers();
    });

    it('counts what is still owed on a partly paid bill, and what it brought in', async () => {
      const rows = [
        {
          id: 'partly-overdue',
          status: PayableStatus.PARTIALLY_PAID,
          dueDate: new Date('2026-03-10T00:00:00.000Z'),
          amount: 1000,
          paidAmount: 400,
          paidAt: null,
          updatedAt: new Date('2026-03-01T10:00:00.000Z'),
        },
        {
          id: 'partly-due-later',
          status: PayableStatus.PARTIALLY_PAID,
          dueDate: new Date('2026-04-30T00:00:00.000Z'),
          amount: 500,
          paidAmount: 100,
          paidAt: null,
          updatedAt: new Date('2026-03-01T10:00:00.000Z'),
        },
      ] as Payable[];
      vi.spyOn(payableRepository, 'find').mockResolvedValue(rows);
      vi.useFakeTimers().setSystemTime(new Date('2026-03-17T12:00:00.000Z'));

      const result = await service.getSummary('workspace-1');

      expect(result).toMatchObject({
        overdue: 600,
        overdueCount: 1,
        toPay: 400,
        toPayCount: 1,
        paidTotal: 500,
        paidTotalCount: 2,
        paidThisMonth: 0,
      });
      vi.useRealTimers();
    });

    it('converts what is owed at today\'s rate and what was paid at its own day\'s', async () => {
      vi.spyOn(workspaceRepository, 'findOne').mockResolvedValue({ currency: 'USD' } as Workspace);
      vi.spyOn(payableRepository, 'find').mockResolvedValue([
        {
          id: 'paid',
          status: PayableStatus.PAID,
          dueDate: new Date('2026-03-05T00:00:00.000Z'),
          amount: 1000,
          currency: 'ILS',
          paidAt: new Date('2026-03-05T10:00:00.000Z'),
          updatedAt: new Date('2026-03-05T10:00:00.000Z'),
        },
        {
          id: 'open',
          status: PayableStatus.TO_PAY,
          dueDate: new Date('2026-03-20T00:00:00.000Z'),
          amount: 1000,
          currency: 'ILS',
          paidAt: null,
          updatedAt: new Date('2026-03-01T10:00:00.000Z'),
        },
      ] as Payable[]);
      // One currency, two days: a lookup each, never one rate for both.
      exchangeRatesService.getRateOrNull.mockImplementation(async (_from: string, _to: string, day?: Date) =>
        day ? 0.3 : 0.25,
      );
      vi.useFakeTimers().setSystemTime(new Date('2026-03-17T12:00:00.000Z'));

      const result = await service.getSummary('workspace-1');

      expect(result.paidTotal).toBeCloseTo(300);
      expect(result.toPay).toBeCloseTo(250);
      vi.useRealTimers();
    });

    it("counts what is not in an account yet at the payment day's rate, as a part of the paid total", async () => {
      // 100 ILS paid on 5 March at 0.30, today 0.45, no bank row yet: the whole 30 is "not in an account".
      vi.spyOn(payableRepository, 'find').mockResolvedValue([
        {
          id: 'paid-unbooked',
          status: PayableStatus.PAID,
          dueDate: new Date('2026-03-05T00:00:00.000Z'),
          amount: 100,
          currency: 'ILS',
          paidAt: new Date('2026-03-05T10:00:00.000Z'),
          updatedAt: new Date('2026-03-05T10:00:00.000Z'),
        },
      ] as Payable[]);
      exchangeRatesService.getRateOrNull.mockImplementation(async (_from: string, _to: string, day?: Date) =>
        day ? 0.3 : 0.45,
      );
      const unbooked = { unbookedByPayable: vi.fn().mockResolvedValue(new Map([['paid-unbooked', 100]])) };
      Object.assign(service, { unbookedPayments: unbooked });
      vi.useFakeTimers().setSystemTime(new Date('2026-03-17T12:00:00.000Z'));

      try {
        const result = await service.getSummary('workspace-1');

        expect(result.paidTotal).toBeCloseTo(30);
        // Not 45: a part never larger than the total it is a part of.
        expect(result.unbookedTotal).toBeCloseTo(30);
      } finally {
        Object.assign(service, { unbookedPayments: undefined });
        vi.useRealTimers();
      }
    });

    describe('each payment at the rate of its own day', () => {
      // ILS to KZT: 0.30 on 5 March, 0.40 on 10 March, 0.45 on 17 March, 0.50 on 20 March.
      const RATES: Record<string, number> = {
        '2026-03-05': 0.3,
        '2026-03-10': 0.4,
        '2026-03-17': 0.45,
        '2026-03-20': 0.5,
      };
      const payment = (paidOn: string, amount: number) =>
        ({ payableId: 'bill', amount, paidOn }) as PayablePayment;
      const summaryOf = async (bill: Partial<Payable>, payments: PayablePayment[], unbooked = 0) => {
        vi.spyOn(payableRepository, 'find').mockResolvedValue([
          { id: 'bill', amount: 100, currency: 'ILS', dueDate: new Date('2026-03-01T00:00:00.000Z'), ...bill },
        ] as Payable[]);
        vi.spyOn(paymentRepository, 'find').mockResolvedValue(payments);
        Object.assign(service, {
          unbookedPayments: { unbookedByPayable: vi.fn().mockResolvedValue(new Map([['bill', unbooked]])) },
        });
        return service.getSummary('workspace-1');
      };

      beforeEach(() => {
        exchangeRatesService.getRateOrNull.mockImplementation(async (_from: string, _to: string, day?: Date) =>
          day ? RATES[day.toISOString().slice(0, 10)] : 0.6,
        );
        vi.useFakeTimers().setSystemTime(new Date('2026-03-21T12:00:00.000Z'));
      });
      afterEach(() => {
        Object.assign(service, { unbookedPayments: undefined });
        vi.useRealTimers();
      });

      it('counts a part payment at its day, and an edit to the bill later does not move it', async () => {
        const partlyPaid = { status: PayableStatus.PARTIALLY_PAID, paidAmount: 50, paidAt: null };
        const payments = [payment('2026-03-05', 50)];

        const edited17 = await summaryOf({ ...partlyPaid, updatedAt: new Date('2026-03-17T09:00:00.000Z') }, payments);
        const edited20 = await summaryOf({ ...partlyPaid, updatedAt: new Date('2026-03-20T09:00:00.000Z') }, payments);

        // 50 × 0.30, not 50 × 0.45 (the day of the edit).
        expect(edited17.paidTotal).toBeCloseTo(15);
        expect(edited20.paidTotal).toBeCloseTo(15);
      });

      it('adds two payments each at its own day, and keeps the part not in an account inside', async () => {
        const result = await summaryOf(
          {
            status: PayableStatus.PAID,
            paidAmount: 100,
            paidAt: new Date('2026-03-10T00:00:00.000Z'),
            updatedAt: new Date('2026-03-17T09:00:00.000Z'),
          },
          [payment('2026-03-05', 50), payment('2026-03-10', 50)],
          50,
        );

        // 50 × 0.30 + 50 × 0.40, not 100 × 0.40 (the day it closed).
        expect(result.paidTotal).toBeCloseTo(35);
        // Half of what the bill brought in, at its rate: 17.5 of 35.
        expect(result.unbookedTotal).toBeCloseTo(17.5);
      });
    });

    it('does not name a currency only an archived bill is in: no figure holds it', async () => {
      vi.spyOn(workspaceRepository, 'findOne').mockResolvedValue({ currency: 'USD' } as Workspace);
      vi.spyOn(payableRepository, 'find').mockResolvedValue([
        {
          id: 'archived-ils',
          status: PayableStatus.ARCHIVED,
          dueDate: new Date('2026-03-05T00:00:00.000Z'),
          amount: 100,
          currency: 'ILS',
          paidAt: null,
          updatedAt: new Date('2026-03-05T10:00:00.000Z'),
        },
        {
          id: 'usd',
          status: PayableStatus.TO_PAY,
          dueDate: new Date('2026-03-20T00:00:00.000Z'),
          amount: 10,
          currency: 'USD',
          paidAt: null,
          updatedAt: new Date('2026-03-01T10:00:00.000Z'),
        },
      ] as Payable[]);
      exchangeRatesService.getRateOrNull.mockResolvedValue(0.3);
      vi.useFakeTimers().setSystemTime(new Date('2026-03-17T12:00:00.000Z'));

      const result = await service.getSummary('workspace-1');

      expect(result.convertedCurrencies).toEqual([]);
      vi.useRealTimers();
    });

    it('names the currencies it converted, so the totals can say so', async () => {
      vi.spyOn(workspaceRepository, 'findOne').mockResolvedValue({ currency: 'USD' } as Workspace);
      vi.spyOn(payableRepository, 'find').mockResolvedValue([
        {
          id: 'ils',
          status: PayableStatus.PAID,
          dueDate: new Date('2026-03-05T00:00:00.000Z'),
          amount: 3500,
          currency: 'ILS',
          paidAt: new Date('2026-03-05T10:00:00.000Z'),
          updatedAt: new Date('2026-03-05T10:00:00.000Z'),
        },
        {
          id: 'usd',
          status: PayableStatus.TO_PAY,
          dueDate: new Date('2026-03-20T00:00:00.000Z'),
          amount: 10,
          currency: 'USD',
          paidAt: null,
          updatedAt: new Date('2026-03-01T10:00:00.000Z'),
        },
      ] as Payable[]);
      exchangeRatesService.getRateOrNull.mockResolvedValue(0.3);
      vi.useFakeTimers().setSystemTime(new Date('2026-03-17T12:00:00.000Z'));

      const result = await service.getSummary('workspace-1');

      expect(result.convertedCurrencies).toEqual(['ILS']);
      expect(result.paidTotal).toBeCloseTo(1050);
      vi.useRealTimers();
    });

    it('leaves a figure null when a bill has no rate, and names the currency and the day (#787)', async () => {
      vi.spyOn(workspaceRepository, 'findOne').mockResolvedValue({ currency: 'USD' } as Workspace);
      vi.spyOn(payableRepository, 'find').mockResolvedValue([
        {
          id: 'xts',
          status: PayableStatus.TO_PAY,
          dueDate: new Date('2026-03-20T00:00:00.000Z'),
          amount: 10,
          currency: 'XTS',
          paidAt: null,
          updatedAt: new Date('2026-03-01T10:00:00.000Z'),
        },
      ] as Payable[]);
      exchangeRatesService.getRateOrNull.mockResolvedValue(null);
      vi.useFakeTimers().setSystemTime(new Date('2026-03-17T12:00:00.000Z'));

      const result = await service.getSummary('workspace-1');

      expect(result.toPay).toBeNull();
      // The other figures held nothing from XTS.
      expect(result.paidTotal).toBe(0);
      expect(result.missingRates).toEqual(['XTS']);
      expect(result.missing).toEqual([{ currency: 'XTS', firstDay: expect.any(String) }]);
      // Not "converted from XTS" beside "no rate for XTS".
      expect(result.convertedCurrencies).toEqual([]);
      vi.useRealTimers();
    });

    it('treats past-due unpaid items as overdue immediately in summary', async () => {
      // Bills and workspace in one currency: this is about adding up, not converting.
      vi.spyOn(workspaceRepository, 'findOne').mockResolvedValue({ currency: 'USD' } as Workspace);
      const rows = [
        {
          id: 'payable-past-due',
          status: PayableStatus.TO_PAY,
          dueDate: new Date('2026-03-10T00:00:00.000Z'),
          amount: 1500,
          paidAt: null,
          updatedAt: new Date('2026-03-01T10:00:00.000Z'),
        },
        {
          id: 'payable-scheduled',
          status: PayableStatus.SCHEDULED,
          dueDate: new Date('2026-03-19T00:00:00.000Z'),
          amount: 700,
          paidAt: null,
          updatedAt: new Date('2026-03-01T10:00:00.000Z'),
        },
      ] as Payable[];
      vi.spyOn(payableRepository, 'find').mockResolvedValue(rows);
      vi.useFakeTimers().setSystemTime(new Date('2026-03-17T12:00:00.000Z'));

      const result = await service.getSummary('workspace-1');

      expect(result).toEqual({
        toPay: 700,
        overdue: 1500,
        dueThisWeek: 700,
        paidThisMonth: 0,
        paidTotal: 0,
        toPayCount: 1,
        overdueCount: 1,
        paidTotalCount: 0,
        dueThisWeekCount: 1,
        unbookedTotal: 0,
        unbookedCount: 0,
        overpaidTotal: 0,
        convertedCurrencies: [],
      });
      vi.useRealTimers();
    });
  });

  describe('exportData', () => {
    it('passes filtered data to export service', async () => {
      const data = {
        filePath: '/tmp/payables.csv',
        fileName: 'payables.csv',
        contentType: 'text/csv',
      };
      vi.spyOn(service, 'getExportData').mockResolvedValue([payableEntity]);
      exportService.exportPayables.mockResolvedValue(data);

      const result = await service.exportData('workspace-1', {
        format: 'csv',
        status: PayableStatus.TO_PAY,
      });

      expect(service.getExportData).toHaveBeenCalledWith('workspace-1', {
        format: 'csv',
        status: PayableStatus.TO_PAY,
      });
      expect(exportService.exportPayables).toHaveBeenCalledWith([payableEntity], 'csv');
      expect(result).toEqual(data);
    });
  });

  describe('helper queries', () => {
    it('finds overdue payables and due-soon payables', async () => {
      const queryBuilder = {
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        setParameter: vi.fn().mockReturnThis(),
        getMany: vi.fn(),
      };
      vi.spyOn(payableRepository, 'createQueryBuilder').mockReturnValue(queryBuilder as never);
      vi.useFakeTimers().setSystemTime(new Date('2026-03-17T12:00:00.000Z'));
      // The query is the wide net; each row is then judged on its own workspace's day.
      const late = { ...payableEntity, dueDate: new Date('2026-03-10T00:00:00.000Z') };
      const soon = { ...payableEntity, dueDate: new Date('2026-03-18T00:00:00.000Z'), remindDaysBefore: 3 };
      queryBuilder.getMany.mockResolvedValueOnce([late, soon]).mockResolvedValueOnce([late, soon]);

      const overdue = await service.findOverduePayables();
      const dueSoon = await service.findDueSoonPayables();

      expect(overdue).toEqual([late]);
      expect(dueSoon).toEqual([soon]);
      expect(queryBuilder.andWhere).toHaveBeenCalled();
      // Each bill's own lead, from today: not a fixed number of days for all.
      expect(queryBuilder.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('payable.remindDaysBefore'),
      );
      expect(queryBuilder.setParameter).toHaveBeenCalledWith('from', '2026-03-16');
      vi.useRealTimers();
    });

    it('reminds a partly paid bill of the rest before its day (#1863)', async () => {
      // Only the status filter of the query is played here: rows outside it are not returned.
      let statuses: string[] = [];
      const queryBuilder = {
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn(function (this: unknown, _sql: string, params?: { statuses?: string[] }) {
          if (params?.statuses) statuses = params.statuses;
          return this;
        }),
        setParameter: vi.fn().mockReturnThis(),
        getMany: vi.fn(async () => [partlyPaid].filter(row => statuses.includes(row.status))),
      };
      vi.spyOn(payableRepository, 'createQueryBuilder').mockReturnValue(queryBuilder as never);
      vi.useFakeTimers().setSystemTime(new Date('2026-03-18T08:00:00.000Z'));
      const partlyPaid = {
        ...payableEntity,
        vendor: 'ACME Store',
        amount: '1000',
        paidAmount: '400',
        status: PayableStatus.PARTIALLY_PAID,
        dueDate: new Date('2026-03-20T00:00:00.000Z'),
        remindDaysBefore: 3,
      };

      expect(await service.findDueSoonPayables()).toEqual([partlyPaid]);
      // One marked partly paid with nothing left to pay is not reminded of 0.
      expect(queryBuilder.andWhere).toHaveBeenCalledWith(
        '(payable.status <> :partly OR payable.amount > payable.paidAmount)',
        { partly: PayableStatus.PARTIALLY_PAID },
      );
      vi.useRealTimers();
    });

    it('detects overdue payables from status and due date', () => {
      vi.useFakeTimers().setSystemTime(new Date('2026-03-17T12:00:00.000Z'));

      expect(
        service.isOverdue({
          status: PayableStatus.TO_PAY,
          dueDate: new Date('2026-03-10T00:00:00.000Z'),
        } as Payable),
      ).toBe(true);
      expect(
        service.isOverdue({
          status: PayableStatus.PAID,
          dueDate: new Date('2026-03-10T00:00:00.000Z'),
        } as Payable),
      ).toBe(false);

      vi.useRealTimers();
    });

    it('markOverduePayables only updates newly overdue rows', async () => {
      vi.spyOn(service, 'findOverduePayables').mockResolvedValue([
        { ...payableEntity, status: PayableStatus.TO_PAY } as Payable,
        { ...payableEntity, id: 'payable-2', status: PayableStatus.OVERDUE } as Payable,
      ]);
      const saveSpy = vi.spyOn(payableRepository, 'save').mockResolvedValue({
        ...payableEntity,
        status: PayableStatus.OVERDUE,
      });

      const result = await service.markOverduePayables();

      expect(saveSpy).toHaveBeenCalledTimes(1);
      expect(result).toHaveLength(1);
    });
  });
});
