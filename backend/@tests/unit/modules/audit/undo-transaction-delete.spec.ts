import { Logger } from '@nestjs/common';
import { AuditAction, type AuditEvent, EntityType } from '@/entities/audit-event.entity';
import { undoTransactionDelete } from '@/modules/audit/rollback/undo-transaction-delete';

/** The entry checks that come before any write (#1774). */
describe('undoTransactionDelete: which entries it puts back', () => {
  const event = {
    id: 'evt-1',
    workspaceId: 'ws-1',
    entityId: 'txn-1',
    entityType: EntityType.TRANSACTION,
    action: AuditAction.DELETE,
    diff: { before: { id: 'txn-1', amount: 42, transactionDate: '2026-07-03' }, after: null },
    meta: null,
  } as unknown as AuditEvent;

  /** The entry's state under its lock, whether the row is back, and whether a rollback names it. */
  const managerWith = ({ undoable, back, undoneBefore }: Record<string, boolean>) => {
    const tx = {
      exists: vi.fn(async () => back),
      query: vi.fn(async (sql: string) => {
        if (sql.includes('FOR UPDATE')) return [{ is_undoable: undoable }];
        if (sql.includes('rollbackOf')) return undoneBefore ? [{ '?column?': 1 }] : [];
        return [];
      }),
    };
    return { manager: { transaction: async (work: (m: typeof tx) => unknown) => work(tx) }, tx };
  };
  const undo = (manager: unknown) =>
    undoTransactionDelete({ logger: new Logger('test') }, event, manager as never, 'user-1');

  it('refuses a spent entry whose row was deleted again', async () => {
    const { manager, tx } = managerWith({ undoable: false, back: false, undoneBefore: false });

    await expect(undo(manager)).rejects.toMatchObject({
      response: { code: 'AUDIT_ROLLBACK_CHANGED_SINCE' },
    });
    expect(tx.query).not.toHaveBeenCalledWith(expect.stringContaining('SET is_undoable'), expect.anything());
  });

  it('refuses an entry a rollback already names, though it is still marked undoable', async () => {
    const { manager } = managerWith({ undoable: true, back: false, undoneBefore: true });

    await expect(undo(manager)).rejects.toMatchObject({
      response: { code: 'AUDIT_ROLLBACK_CHANGED_SINCE' },
    });
  });

  it('answers "already back" while the row is there', async () => {
    const { manager } = managerWith({ undoable: true, back: true, undoneBefore: false });

    await expect(undo(manager)).rejects.toMatchObject({
      response: { code: 'TRANSACTION_ALREADY_BACK' },
    });
  });
});
