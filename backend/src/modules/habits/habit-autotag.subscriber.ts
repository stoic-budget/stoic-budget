import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type {
  DataSource,
  EntityManager,
  EntitySubscriberInterface,
  InsertEvent,
  QueryRunner,
  TransactionCommitEvent,
  TransactionRollbackEvent,
  UpdateEvent,
} from 'typeorm';
import { Transaction } from '../../entities/transaction.entity';
import { applyRememberedHabits } from '../tags/habit-memory';

/**
 * A new row of a payee a habit remembers gets the habit; so does a row whose
 * payee changes through `save()`. Only `save()` reaches a subscriber: the
 * row's payee picker writes with `update()` and applies the habits itself
 * (payees.service), a payee merge carries the memory over (payee-truncation).
 * A row moved away keeps the habit it had.
 *
 * The habit is added once the row's transaction has committed, never inside
 * it: TypeORM runs every subscriber of an insert at the same time on the same
 * connection, so a statement of ours there could interleave with another
 * subscriber's savepoints and leave the import's transaction aborted, which
 * Postgres then commits as a silent rollback. A failure here is logged and
 * loses only the habit, never the row.
 */
@Injectable()
export class HabitAutoTagSubscriber implements EntitySubscriberInterface<Transaction> {
  private readonly logger = new Logger(HabitAutoTagSubscriber.name);
  /** Rows written inside an open transaction, by connection, until it ends. */
  private readonly pending = new WeakMap<QueryRunner, Set<string>>();

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    dataSource.subscribers.push(this);
  }

  listenTo() {
    return Transaction;
  }

  async afterInsert(event: InsertEvent<Transaction>): Promise<void> {
    const row = event.entity;
    if (row?.id && row.payeeId) {
      await this.after(event.queryRunner, row.id);
    }
  }

  async afterUpdate(event: UpdateEvent<Transaction>): Promise<void> {
    const row = event.entity as Partial<Transaction> | undefined;
    const payeeChanged = event.updatedColumns.some(column => column.propertyName === 'payeeId');
    if (row?.id && row.payeeId && payeeChanged) {
      await this.after(event.queryRunner, row.id);
    }
  }

  async afterTransactionCommit(event: TransactionCommitEvent): Promise<void> {
    // A nested transaction's commit is a released savepoint: wait for the outermost.
    if (event.queryRunner.isTransactionActive) {
      return;
    }
    const ids = this.pending.get(event.queryRunner);
    this.pending.delete(event.queryRunner);
    if (ids?.size) {
      // On the connection that just committed, which this commit still holds:
      // asking the pool for another while every connection waits here would
      // leave it empty for good.
      await this.apply(event.queryRunner.manager, [...ids]);
    }
  }

  afterTransactionRollback(event: TransactionRollbackEvent): void {
    if (!event.queryRunner.isTransactionActive) {
      this.pending.delete(event.queryRunner);
    }
  }

  private async after(queryRunner: QueryRunner | undefined, id: string): Promise<void> {
    if (!queryRunner?.isTransactionActive) {
      await this.apply(queryRunner?.manager ?? this.dataSource.manager, [id]);
      return;
    }
    const ids = this.pending.get(queryRunner) ?? new Set<string>();
    ids.add(id);
    this.pending.set(queryRunner, ids);
  }

  private async apply(manager: EntityManager, ids: string[]): Promise<void> {
    try {
      await applyRememberedHabits(manager, ids);
    } catch (error) {
      this.logger.warn(
        `Could not apply remembered habits to ${ids.length} transaction(s): ${
          error instanceof Error ? error.name : 'unknown error'
        }`,
      );
    }
  }
}
