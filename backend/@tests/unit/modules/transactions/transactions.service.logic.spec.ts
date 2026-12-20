import {
  type Statement,
  type Transaction,
  type User,
  type WorkspaceMember,
  WorkspaceRole,
} from '@/entities';
import { AuditService } from '@/modules/audit/audit.service';
import { TransactionsService } from '@/modules/transactions/transactions.service';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Repository } from 'typeorm';

function createRepoMock<T>() {
  return {
    findOne: vi.fn(),
    save: vi.fn(async (data: Partial<T>) => data as T),
    delete: vi.fn(async () => ({ affected: 1 })),
    createQueryBuilder: vi.fn(),
  } as unknown as Repository<T> & Record<string, any>;
}

describe('TransactionsService', () => {
  const transactionRepository = createRepoMock<Transaction>();
  const statementRepository = createRepoMock<Statement>();
  const userRepository = createRepoMock<User>();
  const workspaceMemberRepository = createRepoMock<WorkspaceMember>();
  const cacheManager = { get: vi.fn(), set: vi.fn() };
  const auditService = { createEvent: vi.fn(), createBatchEvents: vi.fn() } as AuditService;

  let service: TransactionsService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new TransactionsService(
      transactionRepository as any,
      statementRepository as any,
      userRepository as any,
      workspaceMemberRepository as any,
      { findOne: vi.fn(async () => null), create: vi.fn(x => x), save: vi.fn(async x => x) } as any,
      cacheManager as any,
      auditService as any,
    );
  });

  it('denies update when member has canEditStatements=false', async () => {
    userRepository.findOne = vi.fn(async () => ({
      id: 'u1',
      workspaceId: 'w1',
    }));
    workspaceMemberRepository.findOne = vi.fn(async () => ({
      role: WorkspaceRole.MEMBER,
      permissions: { canEditStatements: false },
    }));

    await expect(service.update('t1', 'w1', 'u1', { amount: 1 } as any)).rejects.toThrow(
      ForbiddenException,
    );
    expect(transactionRepository.findOne).not.toHaveBeenCalled();
  });

  it('recalculates amount and transactionType when debit/credit changes', async () => {
    userRepository.findOne = vi.fn(async () => ({
      id: 'u1',
      workspaceId: 'w1',
    }));
    workspaceMemberRepository.findOne = vi.fn(async () => ({
      role: WorkspaceRole.OWNER,
      permissions: null,
    }));
    transactionRepository.findOne = vi.fn(async () => ({
      id: 't1',
      debit: null,
      credit: null,
      amount: 0,
      statement: { userId: 'u1' },
    }));
    transactionRepository.save = vi.fn(async (tx: any) => tx);
    (transactionRepository as any).manager = {
      getRepository: () => ({ findOne: async () => ({ currency: 'EUR' }), exists: async () => false }),
    };

    const updated = await service.update('t1', 'w1', 'u1', { debit: 100 } as any);

    expect(updated.amount).toBe(100);
    expect(updated.transactionType).toBe('expense');
  });

  it('calculates amount from amountForeign*exchangeRate when amount not provided', async () => {
    userRepository.findOne = vi.fn(async () => ({
      id: 'u1',
      workspaceId: 'w1',
    }));
    workspaceMemberRepository.findOne = vi.fn(async () => ({
      role: WorkspaceRole.ADMIN,
      permissions: null,
    }));
    transactionRepository.findOne = vi.fn(async () => ({
      id: 't1',
      amount: 0,
      debit: null,
      credit: null,
      statement: { userId: 'u1' },
    }));
    transactionRepository.save = vi.fn(async (tx: any) => tx);
    (transactionRepository as any).manager = {
      getRepository: () => ({ findOne: async () => ({ currency: 'EUR' }), exists: async () => false }),
    };

    const updated = await service.update('t1', 'w1', 'u1', {
      amountForeign: 10,
      exchangeRate: 500,
    } as any);

    expect(updated.amount).toBe(5000);
  });

  it("rounds an edited amount to the row's currency minor units (#1139)", async () => {
    userRepository.findOne = vi.fn(async () => ({ id: 'u1', workspaceId: 'w1' }));
    workspaceMemberRepository.findOne = vi.fn(async () => ({
      role: WorkspaceRole.OWNER,
      permissions: null,
    }));
    transactionRepository.save = vi.fn(async (tx: any) => tx);
    (transactionRepository as any).manager = {
      getRepository: () => ({ findOne: async () => ({ currency: 'EUR' }), exists: async () => false }),
    };
    const edit = async (currency: string, body: Record<string, number>) => {
      transactionRepository.findOne = vi.fn(async () => ({
        id: 't1',
        currency,
        debit: null,
        credit: null,
        amount: 0,
        statement: { userId: 'u1' },
      }));
      const updated = await service.update('t1', 'w1', 'u1', body as any);
      return [updated.debit, updated.credit, updated.amount];
    };

    expect(await edit('EUR', { debit: 12.3456 })).toEqual([12.35, null, 12.35]);
    expect(await edit('USD', { credit: 0.005 })).toEqual([null, 0.01, 0.01]);
    expect(await edit('KWD', { debit: 12.3456 })).toEqual([12.346, null, 12.346]);
    expect(await edit('JPY', { amount: 1500.4 })).toEqual([null, null, 1500]);
  });

  it('re-rounds the stored amounts when an edit changes only the currency (#1139)', async () => {
    userRepository.findOne = vi.fn(async () => ({ id: 'u1', workspaceId: 'w1' }));
    workspaceMemberRepository.findOne = vi.fn(async () => ({
      role: WorkspaceRole.OWNER,
      permissions: null,
    }));
    transactionRepository.save = vi.fn(async (tx: any) => tx);
    (transactionRepository as any).manager = {
      getRepository: () => ({ findOne: async () => ({ currency: 'EUR' }), exists: async () => false }),
    };
    transactionRepository.findOne = vi.fn(async () => ({
      id: 't1',
      currency: 'KWD',
      debit: '12.345',
      credit: null,
      amount: '12.345',
      statement: { userId: 'u1' },
    }));

    const updated = await service.update('t1', 'w1', 'u1', { currency: 'EUR' } as any);

    expect([updated.debit, updated.credit, updated.amount]).toEqual([12.35, null, 12.35]);
  });

  it('refuses a new amount on an expense money was paid back for, until unlinked', async () => {
    userRepository.findOne = vi.fn(async () => ({ id: 'u1', workspaceId: 'w1' }));
    workspaceMemberRepository.findOne = vi.fn(async () => ({
      role: WorkspaceRole.OWNER,
      permissions: null,
    }));
    transactionRepository.save = vi.fn(async (tx: any) => tx);
    const exists = vi.fn(async () => true);
    (transactionRepository as any).manager = {
      getRepository: () => ({ findOne: async () => ({ currency: 'EUR' }), exists }),
    };
    transactionRepository.findOne = vi.fn(async () => ({
      id: 't1',
      workspaceId: 'w1',
      currency: 'EUR',
      transactionType: 'expense',
      debit: '40',
      credit: null,
      amount: '40',
      statement: { userId: 'u1' },
    }));

    await expect(service.update('t1', 'w1', 'u1', { debit: 10 } as any)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'TRANSACTION_REIMBURSEMENT_LINKED_EDIT' }),
    });
    expect(exists).toHaveBeenCalledWith({ where: { workspaceId: 'w1', reimbursementOfId: 't1' } });
    expect(transactionRepository.save).not.toHaveBeenCalled();
    // The same amount, sent again with a comment, is no change.
    await service.update('t1', 'w1', 'u1', { debit: 40, comments: 'Trip' } as any);
    expect(transactionRepository.save).toHaveBeenCalled();
  });

  it('returns transaction when found', async () => {
    transactionRepository.findOne = vi.fn(async () => ({
      id: 't1',
      workspaceId: 'w1',
    }));

    const result = await service.findOne('t1', 'w1');

    expect(result.id).toBe('t1');
  });

  it('throws NotFoundException if transaction does not exist', async () => {
    transactionRepository.findOne = vi.fn(async () => null);
    await expect(service.findOne('missing', 'w1')).rejects.toThrow(NotFoundException);
  });

  it('bulkUpdate returns only successfully updated transactions', async () => {
    userRepository.findOne = vi.fn(async () => ({
      id: 'u1',
      workspaceId: null,
    }));
    const updateSpy = vi
      .spyOn(service as any, 'editRow')
      .mockResolvedValueOnce({ saved: { id: 't-ok' }, posted: false } as any)
      .mockRejectedValueOnce(new Error('boom'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const result = await service.bulkUpdate('w1', 'u1', [
      { id: 't-ok', updates: { amount: 1 } as any },
      { id: 't-fail', updates: { amount: 2 } as any },
    ]);

    expect(updateSpy).toHaveBeenCalledTimes(2);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('t-ok');
    expect(consoleSpy).toHaveBeenCalled();
    consoleSpy.mockRestore();
  });
});
