import { restoreExpense } from '../../../../src/modules/receipts/receipt-restore-expense';

const scope = { workspaceId: 'workspace-1', userId: 'user-1' };
const EVENT_ID = 'event-1';
const ROW_ID = 'row-1';

const deleteEvent = (overrides: Record<string, unknown> = {}) => ({
  id: EVENT_ID,
  entityType: 'transaction',
  entityId: ROW_ID,
  action: 'delete',
  isUndoable: true,
  diff: { before: { transactionDate: '2026-11-10' }, after: null },
  ...overrides,
});

function setup({
  event = deleteEvent() as unknown,
  rowExists = false,
  filed = false,
  rollback = vi.fn(async () => ({ success: true })),
  undoneBefore = false,
}: {
  event?: unknown;
  rowExists?: boolean;
  filed?: boolean;
  rollback?: ReturnType<typeof vi.fn>;
  undoneBefore?: boolean;
} = {}) {
  const audit = { findEventById: vi.fn(async () => event), rollback };
  const manager = {
    query: vi.fn(async () => (undoneBefore ? [{}] : [])),
    findOne: vi.fn(async () => null),
    exists: vi.fn(async (entity: { name: string }) => (entity.name === 'Transaction' ? rowExists : filed)),
  };
  return {
    audit,
    run: () => restoreExpense({ audit, manager } as never, EVENT_ID, scope),
  };
}

describe('restoreExpense', () => {
  it('undoes the delete event and says so', async () => {
    const { audit, run } = setup();
    expect(await run()).toEqual({ auditEventId: EVENT_ID, transactionId: ROW_ID, status: 'restored' });
    expect(audit.rollback).toHaveBeenCalledTimes(1);
    expect(audit.rollback).toHaveBeenCalledWith(EVENT_ID, 'user-1', 'workspace-1');
  });

  it('reads an event that is gone (kept a year) as expired, and undoes nothing', async () => {
    const { audit, run } = setup({ event: null });
    expect(await run()).toEqual({
      auditEventId: EVENT_ID,
      transactionId: null,
      status: 'not_restored',
      reason: 'RECEIPT_EXPENSE_EXPIRED',
    });
    expect(audit.rollback).not.toHaveBeenCalled();
  });

  it('refuses an event that is not an undoable transaction delete', async () => {
    for (const event of [
      deleteEvent({ entityType: 'receipt' }),
      deleteEvent({ action: 'update' }),
      deleteEvent({ isUndoable: false }),
    ]) {
      const { audit, run } = setup({ event });
      expect(await run()).toMatchObject({ status: 'not_restored', reason: 'RECEIPT_EXPENSE_UNDO_REFUSED' });
      expect(audit.rollback).not.toHaveBeenCalled();
    }
  });

  it('counts a row that is there already as back, without undoing again', async () => {
    const { audit, run } = setup({ rowExists: true });
    expect(await run()).toMatchObject({ status: 'already_back', transactionId: ROW_ID });
    expect(audit.rollback).not.toHaveBeenCalled();
  });

  it('does not undo an event that was undone before (the row was deleted again on purpose)', async () => {
    const { audit, run } = setup({ undoneBefore: true });
    expect(await run()).toEqual({ auditEventId: EVENT_ID, transactionId: ROW_ID, status: 'already_undone' });
    expect(audit.rollback).not.toHaveBeenCalled();
  });

  it('keeps a row out of a period already filed', async () => {
    const { audit, run } = setup({ filed: true });
    expect(await run()).toMatchObject({ status: 'not_restored', reason: 'RECEIPT_EXPENSE_PERIOD_FILED' });
    expect(audit.rollback).not.toHaveBeenCalled();
  });

  it('turns a refused or failed undo into a reason, never an error', async () => {
    const refusing = setup({ rollback: vi.fn(async () => ({ success: false })) });
    expect(await refusing.run()).toMatchObject({ status: 'not_restored', reason: 'RECEIPT_EXPENSE_UNDO_REFUSED' });
    const throwing = setup({
      rollback: vi.fn(async () => {
        throw new Error('constraint');
      }),
    });
    expect(await throwing.run()).toMatchObject({ status: 'not_restored', reason: 'RECEIPT_EXPENSE_UNDO_REFUSED' });
  });
});
