import type { Mock } from 'vitest';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, In, IsNull } from 'typeorm';
import {
  Transaction,
  TransactionType,
  TransferPairSource,
} from '../../../../src/entities/transaction.entity';
import { AuditService } from '../../../../src/modules/audit/audit.service';
import { ExchangeRatesService } from '../../../../src/modules/exchange-rates/exchange-rates.service';
import { OwedToMeService } from '../../../../src/modules/owed-to-me/owed-to-me.service';
import { ReimbursementService } from '../../../../src/modules/transactions/services/reimbursement.service';

const WORKSPACE = 'ws-1';

function row(overrides: Partial<Transaction> & { id: string }): Transaction {
  return {
    workspaceId: WORKSPACE,
    transactionDate: new Date('2026-03-10'),
    transactionType: TransactionType.EXPENSE,
    amount: 100,
    debit: 100,
    credit: null,
    currency: 'EUR',
    categoryId: null,
    isDuplicate: false,
    isPending: false,
    splitGroupId: null,
    transferPairId: null,
    transferPairSource: null,
    reimbursementOfId: null,
    ...overrides,
  } as Transaction;
}

/**
 * The link's steps against mocks; what it does to the totals, the category and
 * the cost is tested against Postgres (`@tests/integration/reimbursement-flows`).
 */
describe('ReimbursementService', () => {
  let service: ReimbursementService;
  const repository: { findOne: Mock; update: Mock; createQueryBuilder: Mock; manager?: unknown } = {
    findOne: vi.fn(),
    update: vi.fn(),
    createQueryBuilder: vi.fn(),
  };
  /** The database transaction: the row lock and the repayments query answer nothing. */
  const manager = {
    query: vi.fn(async () => []),
    getRepository: vi.fn(() => repository),
  };
  repository.manager = manager;
  const dataSource = {
    manager,
    transaction: vi.fn(async (work: (em: typeof manager) => unknown) => work(manager)),
  };
  const rates = { getRateOrNull: vi.fn(async () => null) };
  /** The rows `findOne` answers, by id: read once before the locks and again under them. */
  const rowsAre = (...rows: Transaction[]) =>
    repository.findOne.mockImplementation(async ({ where }: { where: { id: string } }) =>
      rows.find(found => found.id === where.id) ?? null,
    );
  const owedToMe = { openExpenseIds: vi.fn(async () => [] as string[]) };

  beforeEach(async () => {
    vi.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        ReimbursementService,
        { provide: getRepositoryToken(Transaction), useValue: repository },
        { provide: DataSource, useValue: dataSource },
        { provide: ExchangeRatesService, useValue: rates },
        { provide: OwedToMeService, useValue: owedToMe },
        { provide: AuditService, useValue: { createEvent: vi.fn() } },
      ],
    }).compile();
    service = module.get(ReimbursementService);
  });

  const income = (overrides: Partial<Transaction> = {}) =>
    row({
      id: 'inc',
      transactionType: TransactionType.INCOME,
      debit: null,
      credit: 120,
      amount: 120,
      ...overrides,
    });
  const expense = (overrides: Partial<Transaction> = {}) =>
    row({ id: 'exp', amount: 120, debit: 120, ...overrides });

  it('pairs a full repayment so both rows leave the aggregates, holding both rows meanwhile', async () => {
    rowsAre(income(), expense());
    repository.update.mockResolvedValue({ affected: 2 });

    const result = await service.link(WORKSPACE, 'inc', 'exp', 'user-1');

    expect(result.full).toBe(true);
    expect(manager.query).toHaveBeenCalledWith(expect.stringContaining('FOR UPDATE'), [
      WORKSPACE,
      ['inc', 'exp'],
    ]);
    expect(repository.update).toHaveBeenNthCalledWith(
      1,
      { id: In(['inc', 'exp']), workspaceId: WORKSPACE, transferPairId: IsNull(), splitGroupId: IsNull() },
      expect.objectContaining({
        transferPairId: result.transferPairId,
        transferPairSource: TransferPairSource.MANUAL,
        transferPairKind: 'reimbursement',
      }),
    );
    expect(repository.update).toHaveBeenNthCalledWith(
      2,
      { id: 'inc', workspaceId: WORKSPACE },
      { reimbursementOfId: 'exp' },
    );
  });

  it('only records the link for a partial repayment', async () => {
    rowsAre(income({ credit: 80, amount: 80 }), expense());
    repository.update.mockResolvedValue({ affected: 1 });

    const result = await service.link(WORKSPACE, 'inc', 'exp', 'user-1');

    expect(result).toEqual({ full: false, transferPairId: null });
    expect(repository.update).toHaveBeenCalledTimes(1);
    expect(repository.update).toHaveBeenCalledWith(
      { id: 'inc', workspaceId: WORKSPACE },
      { reimbursementOfId: 'exp' },
    );
  });

  it('looks the day rates up before it locks the rows', async () => {
    rowsAre(income({ currency: 'USD' }), expense());
    // A dollar repayment of a euro expense: the rate is asked for while nothing is held.
    manager.query.mockImplementation(async (sql: string) =>
      sql.includes('FOR UPDATE') ? [] : [{ expense_id: 'exp', amount: '120', currency: 'USD', day: '2026-03-10' }],
    );
    repository.update.mockResolvedValue({ affected: 1 });

    await service.link(WORKSPACE, 'inc', 'exp', null);

    expect(rates.getRateOrNull).toHaveBeenCalled();
    expect(rates.getRateOrNull.mock.invocationCallOrder[0]).toBeLessThan(
      dataSource.transaction.mock.invocationCallOrder[0],
    );
    manager.query.mockImplementation(async () => []);
  });

  it('refuses the wrong directions and rows already linked', async () => {
    await expect(service.link(WORKSPACE, 'inc', 'inc', null)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    rowsAre(expense(), income());
    await expect(service.link(WORKSPACE, 'exp', 'inc', null)).rejects.toBeInstanceOf(
      BadRequestException,
    );

    rowsAre(income({ reimbursementOfId: 'other' }), expense());
    await expect(service.link(WORKSPACE, 'inc', 'exp', null)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('refuses a pending leg and never offers a pending expense as one', async () => {
    rowsAre(income(), expense({ isPending: true }));
    await expect(service.link(WORKSPACE, 'inc', 'exp', null)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'TRANSACTION_LEG_PENDING' }),
    });

    const qb: Record<string, Mock> = {};
    for (const method of ['leftJoin', 'where', 'andWhere', 'setParameter']) qb[method] = vi.fn(() => qb);
    qb.getMany = vi.fn(async () => []);
    repository.createQueryBuilder.mockReturnValue(qb);
    repository.findOne.mockResolvedValueOnce(income());
    await service.candidates(WORKSPACE, 'inc', 'member-1');
    expect(qb.andWhere).toHaveBeenCalledWith('t.isDuplicate = false AND t.isPending = false');
    expect(qb.setParameter).toHaveBeenCalledWith('privacyViewerId', 'member-1');
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('unlinks the pair together with the link', async () => {
    repository.findOne.mockResolvedValueOnce(
      income({
        reimbursementOfId: 'exp',
        transferPairId: 'pair-1',
        transferPairKind: 'reimbursement' as Transaction['transferPairKind'],
      }),
    );
    repository.update.mockResolvedValue({ affected: 2 });
    const qb: Record<string, Mock> = {};
    for (const method of ['where', 'andWhere', 'orderBy']) qb[method] = vi.fn(() => qb);
    qb.getOne = vi.fn(async () => null);
    repository.createQueryBuilder.mockReturnValue(qb);

    await service.unlink(WORKSPACE, 'inc', 'user-1');

    expect(repository.update).toHaveBeenNthCalledWith(
      1,
      { workspaceId: WORKSPACE, transferPairId: 'pair-1' },
      { transferPairId: null, transferPairSource: null, transferPairKind: null },
    );
    expect(repository.update).toHaveBeenNthCalledWith(
      2,
      { id: 'inc', workspaceId: WORKSPACE },
      { reimbursementOfId: null },
    );
  });
});
