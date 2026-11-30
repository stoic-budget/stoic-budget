import { ConflictException } from '@nestjs/common';
import type { DataSource, QueryRunner } from 'typeorm';
import { appError } from '../../../common/errors/app-error';

/** How long an undo waits for the row's lock before it asks to be tried again. */
export const UNDO_LOCK_WAIT_MS = 10_000;

/** Postgres: lock_timeout ran out while waiting for a lock. */
const LOCK_NOT_AVAILABLE = '55P03';

/** The undos of this process, one after another. */
let queue: Promise<unknown> = Promise.resolve();

/**
 * Hands the connection back to pg-pool, or has the pool destroy it when it
 * may still hold the lock. TypeORM's `release()` takes no error; its postgres
 * runner passes one through `releasePostgresConnection`, which is what pg-pool
 * reads as "do not reuse".
 */
async function releaseRunner(runner: QueryRunner, broken: Error | undefined): Promise<void> {
  const destroy = (
    runner as unknown as { releasePostgresConnection?: (error?: Error) => Promise<void> }
  ).releasePostgresConnection;
  if (broken && destroy) {
    await destroy.call(runner, broken);
    return;
  }
  await runner.release();
}

/**
 * Runs one undo of a transaction at a time, so a second undo of the same edit
 * finds the row moved on instead of writing it again. Both ways in take it:
 * the row's History and the activity log.
 *
 * The lock is a session advisory lock on a connection of its own, which covers
 * every instance of the backend. `work` asks the pool for connections of its
 * own (the ordinary update), so the undos of this process wait for each other
 * first: one held lock connection at a time can never leave the pool empty
 * while its holder waits for another. The wait for the lock is bounded, so a
 * row held elsewhere answers "try again" instead of stalling every undo here.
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
    let broken: Error | undefined;
    try {
      await runner.query(`SET lock_timeout = ${UNDO_LOCK_WAIT_MS}`);
      try {
        await runner.query('SELECT pg_advisory_lock(hashtextextended($1, 0))', key);
      } catch (error) {
        if ((error as { code?: string }).code === LOCK_NOT_AVAILABLE) {
          throw new ConflictException(appError('REQUEST_IN_PROGRESS'));
        }
        throw error;
      }
      try {
        return await work();
      } finally {
        await runner
          .query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', key)
          .catch((error: Error) => {
            broken = error;
            throw error;
          });
      }
    } finally {
      if (!broken) {
        await runner.query('RESET lock_timeout').catch((error: Error) => {
          broken = error;
        });
      }
      await releaseRunner(runner, broken);
    }
  });
  queue = run.catch(() => undefined);
  return run;
}
