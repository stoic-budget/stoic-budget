import type { Mock } from 'vitest';
import { AuditAction, type AuditEvent, EntityType } from '@/entities/audit-event.entity';
import { Category } from '@/entities/category.entity';
import { CustomTableColumn } from '@/entities/custom-table-column.entity';
import { CustomTable } from '@/entities/custom-table.entity';
import { CustomTableRow } from '@/entities/custom-table-row.entity';
import { Statement } from '@/entities/statement.entity';
import { Transaction } from '@/entities/transaction.entity';
import { Workspace } from '@/entities/workspace.entity';
import { RollbackService } from '@/modules/audit/rollback/rollback.service';
import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Repository } from 'typeorm';

function createRepoMock<T extends Record<string, any>>() {
  return {
    update: vi.fn(async () => ({ affected: 1 })),
    delete: vi.fn(async () => ({ affected: 1 })),
    create: vi.fn((data: Partial<T>) => data as T),
    save: vi.fn(async (data: Partial<T>) => data as T),
    findOne: vi.fn(async () => null),
  } as unknown as Repository<T> & Record<string, any>;
}

describe('RollbackService', () => {
  const transactionRepository = createRepoMock<Transaction>();
  const statementRepository = createRepoMock<Statement>();
  const categoryRepository = createRepoMock<Category>();
  const customTableRowRepository = createRepoMock<CustomTableRow>();
  const customTableRepository = createRepoMock<CustomTable>();
  const customTableColumnRepository = createRepoMock<CustomTableColumn>();
  const workspaceRepository = createRepoMock<Workspace>();

  let service: RollbackService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new RollbackService(
      transactionRepository as any,
      statementRepository as any,
      categoryRepository as any,
      customTableRowRepository as any,
      customTableRepository as any,
      customTableColumnRepository as any,
      workspaceRepository as any,
    );
  });

  it('never writes a transaction snapshot back whole', async () => {
    const event: AuditEvent = {
      id: 'evt-1',
      entityId: 't1',
      workspaceId: null,
      entityType: EntityType.TRANSACTION,
      action: AuditAction.UPDATE,
      diff: { before: { amount: 10 }, after: { amount: 20 } },
    } as AuditEvent;

    // Field by field, against the row's own history (see audit-rollback-transaction.e2e-spec).
    await expect(service.rollback(event)).rejects.toThrow(ConflictException);
    expect(transactionRepository.update).not.toHaveBeenCalled();
  });

  // Not a trash entry (no source, no workspace): the snapshot path, not the trash undo.
  it('rolls back a statement delete that is not a trash by recreating the entity', async () => {
    const event: AuditEvent = {
      id: 'evt-2',
      entityId: 's1',
      entityType: EntityType.STATEMENT,
      action: AuditAction.DELETE,
      diff: { before: { id: 's1', name: 'Stmt' }, after: null },
    } as AuditEvent;

    const result = await service.rollback(event);

    expect(statementRepository.create).toHaveBeenCalledWith({ id: 's1', name: 'Stmt' });
    expect(statementRepository.save).toHaveBeenCalled();
    expect(result.success).toBe(true);
  });

  describe('a category type put back (#1128)', () => {
    const event = {
      id: 'evt-type',
      workspaceId: 'ws-1',
      entityId: 'cat-1',
      entityType: EntityType.CATEGORY,
      action: AuditAction.UPDATE,
      diff: { before: { type: 'expense' }, after: { type: 'income' } },
    } as unknown as AuditEvent;

    beforeEach(() => {
      (categoryRepository.findOne as Mock).mockResolvedValue({
        id: 'cat-1',
        workspaceId: 'ws-1',
        type: 'income',
      });
    });

    it('is refused while a filed return holds its rows', async () => {
      transactionRepository.count = vi.fn().mockResolvedValueOnce(0).mockResolvedValueOnce(1);

      await expect(service.rollback(event)).rejects.toMatchObject({
        status: 409,
        response: expect.objectContaining({ code: 'TAX_LOCKED' }),
      });

      expect(categoryRepository.findOne).toHaveBeenCalledWith({
        where: { id: 'cat-1', workspaceId: 'ws-1' },
      });
      expect(categoryRepository.update).not.toHaveBeenCalled();
    });

    it('goes ahead when no filed return holds them', async () => {
      transactionRepository.count = vi.fn().mockResolvedValue(0);

      const result = await service.rollback(event);

      expect(categoryRepository.update).toHaveBeenCalledWith('cat-1', { type: 'expense' });
      expect(result.success).toBe(true);
    });

    it('does not ask when the type stays the same', async () => {
      transactionRepository.count = vi.fn();
      (categoryRepository.findOne as Mock).mockResolvedValue({
        id: 'cat-1',
        workspaceId: 'ws-1',
        type: 'expense',
      });

      await service.rollback(event);

      expect(transactionRepository.count).not.toHaveBeenCalled();
      expect(categoryRepository.update).toHaveBeenCalled();
    });
  });

  it('rolls back category create by deleting entity', async () => {
    const event: AuditEvent = {
      id: 'evt-3',
      entityId: 'c1',
      entityType: EntityType.CATEGORY,
      action: AuditAction.CREATE,
      diff: { before: null, after: { id: 'c1', name: 'Cat' } },
    } as AuditEvent;

    const result = await service.rollback(event);

    expect(categoryRepository.delete).toHaveBeenCalledWith('c1');
    expect(result.success).toBe(true);
  });

  it('rolls back table cell updates by restoring prior value', async () => {
    const event: AuditEvent = {
      id: 'evt-4',
      entityId: 'row-1',
      entityType: EntityType.TABLE_CELL,
      action: AuditAction.UPDATE,
      diff: { before: { value: 'old' }, after: { value: 'new' } },
      meta: { cell: { column: 'amount' } },
    } as AuditEvent;

    (customTableRowRepository.findOne as Mock).mockResolvedValue({
      id: 'row-1',
      data: { amount: 'new', other: 1 },
    });

    const result = await service.rollback(event);

    expect(customTableRowRepository.update).toHaveBeenCalledWith('row-1', {
      data: { amount: 'old', other: 1 },
    });
    expect(result.success).toBe(true);
  });

  describe('cells that show an app record', () => {
    const cellEvent = {
      id: 'evt-cell',
      entityId: 'row-1',
      entityType: EntityType.TABLE_CELL,
      action: AuditAction.UPDATE,
      diff: { before: { value: 'Rent' }, after: { value: 'Travel' } },
      meta: { cell: { column: 'c_category' } },
    } as AuditEvent;

    it('refuses to rewrite a source column of a row that came from a record', async () => {
      (customTableRowRepository.findOne as Mock).mockResolvedValue({
        id: 'row-1',
        tableId: 'table-1',
        sourceKey: 'tx-1',
        data: { c_category: 'Travel' },
      });
      (customTableColumnRepository.findOne as Mock).mockResolvedValue({
        key: 'c_category',
        config: { source: { kind: 'app_field', field: 'category' } },
      });

      await expect(service.rollback(cellEvent)).rejects.toMatchObject({
        response: { code: 'CELL_LINKED_TO_APP_RECORD' },
      });
      expect(customTableRowRepository.update).not.toHaveBeenCalled();
      expect(customTableColumnRepository.findOne).toHaveBeenCalledWith({
        where: { tableId: 'table-1', key: 'c_category' },
      });
    });

    it('still rolls back a plain column of the same row', async () => {
      (customTableRowRepository.findOne as Mock).mockResolvedValue({
        id: 'row-1',
        tableId: 'table-1',
        sourceKey: 'tx-1',
        data: { c_category: 'Travel' },
      });
      (customTableColumnRepository.findOne as Mock).mockResolvedValue({
        key: 'c_category',
        config: null,
      });

      const result = await service.rollback(cellEvent);

      expect(result.success).toBe(true);
      expect(customTableRowRepository.update).toHaveBeenCalledWith('row-1', {
        data: { c_category: 'Rent' },
      });
    });

    it('still rolls back a hand-added row of a source table', async () => {
      (customTableRowRepository.findOne as Mock).mockResolvedValue({
        id: 'row-1',
        tableId: 'table-1',
        sourceKey: null,
        data: { c_category: 'Travel' },
      });

      const result = await service.rollback(cellEvent);

      expect(result.success).toBe(true);
      expect(customTableColumnRepository.findOne).not.toHaveBeenCalled();
    });
  });

  it('rolls back custom table delete by recreating entity', async () => {
    const event: AuditEvent = {
      id: 'evt-5',
      entityId: 'table-1',
      entityType: EntityType.CUSTOM_TABLE,
      action: AuditAction.DELETE,
      diff: { before: { id: 'table-1', name: 'Products' }, after: null },
    } as AuditEvent;

    const result = await service.rollback(event);

    expect(customTableRepository.create).toHaveBeenCalledWith({ id: 'table-1', name: 'Products' });
    expect(customTableRepository.save).toHaveBeenCalled();
    expect(result.success).toBe(true);
  });

  it('rolls back custom table column update with before snapshot', async () => {
    const event: AuditEvent = {
      id: 'evt-6',
      entityId: 'column-1',
      entityType: EntityType.CUSTOM_TABLE_COLUMN,
      action: AuditAction.UPDATE,
      diff: { before: { title: 'Old title' }, after: { title: 'New title' } },
    } as AuditEvent;

    const result = await service.rollback(event);

    expect(customTableColumnRepository.update).toHaveBeenCalledWith('column-1', {
      title: 'Old title',
    });
    expect(result.success).toBe(true);
  });

  describe('a change to the workspace itself (#1774)', () => {
    const columns = new Set([
      'name',
      'color',
      'ownerId',
      'vatStatus',
      'vatStatusHistory',
      'currency',
      'settings',
    ]);
    const renamed = (before: Record<string, unknown>, after: Record<string, unknown>) =>
      ({
        id: 'evt-7',
        workspaceId: 'workspace-1',
        entityId: 'workspace-1',
        entityType: EntityType.WORKSPACE,
        action: AuditAction.UPDATE,
        diff: { before, after },
      }) as AuditEvent;
    const tx = { query: vi.fn(), findOne: vi.fn(), update: vi.fn() };
    /** The workspace row as it is now, and whether the entry is still undoable. */
    const now = (row: Record<string, unknown>, undoable = true) => {
      tx.findOne.mockResolvedValue({ id: 'workspace-1', ...row });
      tx.query.mockImplementation(async (sql: string) =>
        sql.startsWith('SELECT') ? [{ is_undoable: undoable }] : [],
      );
    };

    beforeEach(() => {
      (workspaceRepository as any).metadata = {
        findColumnWithPropertyName: (key: string) => (columns.has(key) ? {} : undefined),
      };
      (workspaceRepository as any).manager = {
        transaction: async (work: (manager: typeof tx) => Promise<unknown>) => work(tx),
      };
    });

    it('writes back only the fields the entry changed, and spends the entry', async () => {
      const event = renamed(
        { name: 'Old workspace', color: '#000000', currency: 'EUR', ownerId: 'user-1' },
        { name: 'New workspace', color: '#ffffff', currency: 'EUR', ownerId: 'user-1' },
      );
      now({ name: 'New workspace', color: '#ffffff' });

      const result = await service.rollback(event);

      expect(tx.update).toHaveBeenCalledWith(
        Workspace,
        { id: 'workspace-1' },
        { name: 'Old workspace', color: '#000000' },
      );
      expect(tx.query).toHaveBeenCalledWith(
        expect.stringContaining('SET is_undoable = false'),
        ['evt-7', 'workspace-1'],
      );
      expect(result.success).toBe(true);
    });

    it('never writes the owner or the settings back, even when the entry changed them', async () => {
      const event = renamed(
        { name: 'Old workspace', ownerId: 'user-1', settings: { monthStart: 1 } },
        { name: 'New workspace', ownerId: 'user-2', settings: { monthStart: 15 } },
      );
      now({ name: 'New workspace' });

      await service.rollback(event);

      expect(tx.update).toHaveBeenCalledWith(
        Workspace,
        { id: 'workspace-1' },
        { name: 'Old workspace' },
      );
    });

    it('refuses an entry that changed only the settings', async () => {
      const event = renamed({ settings: { timeZone: 'UTC' } }, { settings: { timeZone: 'Asia/Tokyo' } });

      await expect(service.rollback(event)).rejects.toMatchObject({
        response: { code: 'AUDIT_ROLLBACK_NOT_HERE' },
      });
      expect(tx.update).not.toHaveBeenCalled();
    });

    it('refuses when the field changed again since', async () => {
      const event = renamed({ name: 'Old workspace' }, { name: 'New workspace' });
      now({ name: 'Later workspace' });

      await expect(service.rollback(event)).rejects.toMatchObject({
        response: { code: 'AUDIT_ROLLBACK_CHANGED_SINCE' },
      });
      expect(tx.update).not.toHaveBeenCalled();
    });

    it('refuses an entry spent by a rollback at the same moment', async () => {
      const event = renamed({ name: 'Old workspace' }, { name: 'New workspace' });
      now({ name: 'New workspace' }, false);

      await expect(service.rollback(event)).rejects.toMatchObject({
        response: { code: 'AUDIT_EVENT_NOT_UNDOABLE' },
      });
      expect(tx.update).not.toHaveBeenCalled();
    });

    it('refuses a VAT status change: Tax settings re-assesses the rows', async () => {
      const event = renamed(
        { vatStatus: 'registered', vatStatusHistory: [] },
        { vatStatus: 'not_registered', vatStatusHistory: [] },
      );

      await expect(service.rollback(event)).rejects.toMatchObject({
        response: { code: 'AUDIT_ROLLBACK_VAT_STATUS' },
      });
      expect(tx.update).not.toHaveBeenCalled();
    });

    it('refuses a balance account change filed under the workspace, even one with a name', async () => {
      const event = {
        ...renamed({ name: 'Example Savings' }, { name: 'Example Deposit' }),
        meta: { kind: 'balance_property' },
      };

      await expect(service.rollback(event as AuditEvent)).rejects.toThrow(BadRequestException);
      expect(tx.update).not.toHaveBeenCalled();
    });

    it('refuses an entry filed under the workspace that is not its row', async () => {
      const event = { ...renamed({ name: 'Example Savings' }, {}), action: AuditAction.DELETE };

      await expect(service.rollback(event as AuditEvent)).rejects.toThrow(BadRequestException);
      expect(tx.update).not.toHaveBeenCalled();
    });
  });

  it('answers a failed write in plain words, not the database error', async () => {
    categoryRepository.delete.mockRejectedValue(
      new Error('update or delete on table "categories" violates foreign key constraint'),
    );
    const event = {
      id: 'evt-8',
      entityId: 'cat-9',
      workspaceId: 'ws-1',
      entityType: EntityType.CATEGORY,
      action: AuditAction.CREATE,
      diff: null,
    } as AuditEvent;

    await expect(service.rollback(event)).rejects.toMatchObject({
      response: { code: 'AUDIT_ROLLBACK_FAILED', message: "Couldn't roll back this change" },
    });
  });
});
