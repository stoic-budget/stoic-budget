import type { DataSource } from 'typeorm';

/** The undos of this process, one after another. */
let queue: Promise<unknown> = Promise.resolve();

/**
 * Runs one undo of a transaction at a time, so a second undo of the same edit
 * finds the row moved on instead of writing it again. Both ways in take it:
 * the row's History and the activity log.
 *
 * The lock is a session advisory lock on a connection of its own, which covers
 * every instance of the backend. `work` asks the pool for connections of its
 * own (the ordinary update), so the undos of this process wait for each other
 * first: one held lock connection at a time can never leave the pool empty
 * while its holder waits for another.
 */
export function withRowUndoLock<T>(
  dataSource: DataSource,
  transactionId: string,
  work: () => Promise<T>,
): Promise<T> {
  const run = queue.then(async () => {
    const runner = dataSource.createQueryRunner();
    await runner.connect();
    const key = [`transaction-undo:${transactionId}`];
    try {
      await runner.query('SELECT pg_advisory_lock(hashtextextended($1, 0))', key);
      try {
        return await work();
      } finally {
        await runner.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', key);
      }
    } finally {
      await runner.release();
    }
  });
  queue = run.catch(() => undefined);
  return run;
}
