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
  filedDays = [] as string[],
  rollback = vi.fn(async () => ({ result: { success: true }, announce: vi.fn(async () => {}) })),
  undoneBefore = false,
}: {
  event?: unknown;
  rowExists?: boolean;
  /** Days that fall in a filed period. */
  filedDays?: string[];
  rollback?: ReturnType<typeof vi.fn>;
  undoneBefore?: boolean;
} = {}) {
  const audit = { rollbackDeleteWithin: rollback };
  const tx = {
    getRepository: () => ({ findOne: vi.fn(async () => event) }),
    // The filing lock and the "was it undone before" read are the only raw queries.
    query: vi.fn(async (sql: string) => (sql.includes('audit_events') && undoneBefore ? [{}] : [])),
    findOne: vi.fn(async () => null),
    exists: vi.fn(
      async (
        entity: { name: string },
        options: { where: { periodStart?: { _value: string } } },
      ) => {
        if (entity.name === 'Transaction') return rowExists;
        const day = (options.where.periodStart as unknown as { value: string }).value;
        return filedDays.includes(day);
      },
    ),
  };
  const manager = { transaction: vi.fn(async (work: (tx: unknown) => unknown) => work(tx)) };
  return {
    audit,
    tx,
    run: () => restoreExpense({ audit, manager } as never, EVENT_ID, scope),
  };
}

describe('restoreExpense', () => {
  it('undoes the delete event and says so', async () => {
    const { audit, run } = setup();
    expect(await run()).toEqual({ auditEventId: EVENT_ID, transactionId: ROW_ID, status: 'restored' });
    expect(audit.rollbackDeleteWithin).toHaveBeenCalledTimes(1);
    expect(audit.rollbackDeleteWithin).toHaveBeenCalledWith(expect.anything(), EVENT_ID, 'user-1', 'workspace-1');
  });

  it('reads an event that is gone (kept a year) as expired, and undoes nothing', async () => {
    const { audit, run } = setup({ event: null });
    expect(await run()).toEqual({
      auditEventId: EVENT_ID,
      transactionId: null,
      status: 'not_restored',
      reason: 'RECEIPT_EXPENSE_EXPIRED',
    });
    expect(audit.rollbackDeleteWithin).not.toHaveBeenCalled();
  });

  it('refuses an event that is not an undoable transaction delete', async () => {
    for (const event of [
      deleteEvent({ entityType: 'receipt' }),
      deleteEvent({ action: 'update' }),
      deleteEvent({ isUndoable: false }),
    ]) {
      const { audit, run } = setup({ event });
      expect(await run()).toMatchObject({ status: 'not_restored', reason: 'RECEIPT_EXPENSE_UNDO_REFUSED' });
      expect(audit.rollbackDeleteWithin).not.toHaveBeenCalled();
    }
  });

  it('counts a row that is there already as back, without undoing again', async () => {
    const { audit, run } = setup({ rowExists: true });
    expect(await run()).toMatchObject({ status: 'already_back', transactionId: ROW_ID });
    expect(audit.rollbackDeleteWithin).not.toHaveBeenCalled();
  });

  it('does not undo an event that was undone before (the row was deleted again on purpose)', async () => {
    const { audit, run } = setup({ undoneBefore: true });
    expect(await run()).toEqual({ auditEventId: EVENT_ID, transactionId: ROW_ID, status: 'already_undone' });
    expect(audit.rollbackDeleteWithin).not.toHaveBeenCalled();
  });

  it('keeps a row out of a period already filed, after taking the filing lock', async () => {
    const { audit, tx, run } = setup({ filedDays: ['2026-11-10'] });
    expect(await run()).toMatchObject({ status: 'not_restored', reason: 'RECEIPT_EXPENSE_PERIOD_FILED' });
    expect(tx.query).toHaveBeenCalledWith(expect.stringContaining('pg_advisory_xact_lock'), expect.anything());
    expect(audit.rollbackDeleteWithin).not.toHaveBeenCalled();
  });

  it('keeps the row out when a mirror leg that comes back with it is dated in a filed period', async () => {
    const event = deleteEvent({
      meta: { links: { mirrors: [{ transactionDate: '2025-12-31' }] } },
    });
    const { audit, run } = setup({ event, filedDays: ['2025-12-31'] });
    expect(await run()).toMatchObject({ status: 'not_restored', reason: 'RECEIPT_EXPENSE_PERIOD_FILED' });
    expect(audit.rollbackDeleteWithin).not.toHaveBeenCalled();
  });

  it('does not put a row back whose snapshot has no date, nor one whose mirror leg has none', async () => {
    for (const event of [
      deleteEvent({ diff: { before: {}, after: null } }),
      deleteEvent({ meta: { links: { mirrors: [{}] } } }),
    ]) {
      const { audit, run } = setup({ event });
      expect(await run()).toMatchObject({ status: 'not_restored', reason: 'RECEIPT_EXPENSE_UNDO_REFUSED' });
      expect(audit.rollbackDeleteWithin).not.toHaveBeenCalled();
    }
  });

  it('turns a refused or failed undo into a reason, never an error', async () => {
    const refusing = setup({ rollback: vi.fn(async () => ({ result: { success: false }, announce: vi.fn() })) });
    expect(await refusing.run()).toMatchObject({ status: 'not_restored', reason: 'RECEIPT_EXPENSE_UNDO_REFUSED' });
    const throwing = setup({
      rollback: vi.fn(async () => {
        throw new Error('constraint');
      }),
    });
    expect(await throwing.run()).toMatchObject({ status: 'not_restored', reason: 'RECEIPT_EXPENSE_UNDO_REFUSED' });
  });
});
