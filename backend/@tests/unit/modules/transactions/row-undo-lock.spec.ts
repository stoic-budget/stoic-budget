import { ConflictException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { withRowUndoLock } from '@/modules/transactions/helpers/row-undo-lock';

/** A query runner that answers every query, except the ones a test makes fail. */
function fakeRunner(fail: Record<string, unknown> = {}) {
  const runner = {
    queries: [] as string[],
    connect: vi.fn(async () => undefined),
    release: vi.fn(async () => undefined),
    releasePostgresConnection: vi.fn(async (_error?: Error) => undefined),
    query: vi.fn(async (sql: string) => {
      runner.queries.push(sql);
      const match = Object.keys(fail).find(part => sql.includes(part));
      if (match) {
        throw fail[match];
      }
      return [];
    }),
  };
  const dataSource = { createQueryRunner: () => runner } as unknown as DataSource;
  return { runner, dataSource };
}

describe('withRowUndoLock', () => {
  it('locks with a bounded wait, unlocks and hands the connection back clean', async () => {
    const { runner, dataSource } = fakeRunner();

    await expect(withRowUndoLock(dataSource, 'row-1', async () => 'done')).resolves.toBe('done');

    expect(runner.queries).toEqual([
      expect.stringMatching(/^SET lock_timeout = \d+$/),
      expect.stringContaining('pg_advisory_lock'),
      expect.stringContaining('pg_advisory_unlock'),
      'RESET lock_timeout',
    ]);
    expect(runner.release).toHaveBeenCalledOnce();
    expect(runner.releasePostgresConnection).not.toHaveBeenCalled();
  });

  it('asks to try again when the row stays locked past the wait', async () => {
    const { runner, dataSource } = fakeRunner({
      pg_advisory_lock: Object.assign(new Error('canceling statement due to lock timeout'), {
        code: '55P03',
      }),
    });
    const work = vi.fn(async () => 'done');

    const refused = withRowUndoLock(dataSource, 'row-1', work);

    await expect(refused).rejects.toBeInstanceOf(ConflictException);
    await expect(refused).rejects.toMatchObject({
      response: { code: 'REQUEST_IN_PROGRESS' },
    });
    expect(work).not.toHaveBeenCalled();
    // The lock was never taken: the connection goes back to the pool as it is.
    expect(runner.release).toHaveBeenCalledOnce();
  });

  it('has the pool destroy a connection whose unlock failed', async () => {
    const unlockFailed = new Error('connection reset');
    const { runner, dataSource } = fakeRunner({ pg_advisory_unlock: unlockFailed });

    await expect(withRowUndoLock(dataSource, 'row-1', async () => 'done')).rejects.toBe(
      unlockFailed,
    );

    expect(runner.releasePostgresConnection).toHaveBeenCalledWith(unlockFailed);
    expect(runner.release).not.toHaveBeenCalled();
    expect(runner.queries).not.toContain('RESET lock_timeout');
  });

  it('runs the next undo after one that failed', async () => {
    const first = fakeRunner({ pg_advisory_unlock: new Error('connection reset') });
    await withRowUndoLock(first.dataSource, 'row-1', async () => 'done').catch(() => undefined);

    const next = fakeRunner();
    await expect(withRowUndoLock(next.dataSource, 'row-2', async () => 'next')).resolves.toBe(
      'next',
    );
  });
});
