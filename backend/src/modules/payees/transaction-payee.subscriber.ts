import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntitySubscriberInterface, InsertEvent, UpdateEvent } from 'typeorm';
import { payeeKeyOf } from '../../common/utils/payee-key.util';
import { Transaction, TransferPairKind } from '../../entities/transaction.entity';
import { bornHidden } from '../wallets/private-account-rows.subscriber';
import { resolvePayeeId } from './payee-resolution';

/**
 * Gives every transaction its payee as it is written, whichever of the many
 * paths books it (import, scan, receipt, payable, manual entry, custom table,
 * Telegram). Only `save()` reaches a subscriber: a path that writes with
 * `update()` or a raw insert has to call `resolvePayeeId` itself.
 */
/** A balance adjustment is a bookkeeping row, not a merchant: it never gets a payee. */
const isAdjustment = (row: Pick<Transaction, 'transferPairKind'>) =>
  row.transferPairKind === TransferPairKind.ADJUSTMENT;

@Injectable()
export class TransactionPayeeSubscriber implements EntitySubscriberInterface<Transaction> {
  constructor(@InjectDataSource() dataSource: DataSource) {
    dataSource.subscribers.push(this);
  }

  listenTo() {
    return Transaction;
  }

  async beforeInsert(event: InsertEvent<Transaction>): Promise<void> {
    const transaction = event.entity;
    if (!transaction?.workspaceId || transaction.payeeId || isAdjustment(transaction)) {
      return;
    }
    // A row born hidden (see wallets/private-account-rows) may use a payee that is
    // already known, but never creates one: the Payees page lists every name.
    transaction.payeeId = await resolvePayeeId(
      event.manager,
      transaction.workspaceId,
      transaction,
      { createNew: !(await bornHidden(event.manager, transaction)) },
    );
  }

  /** A corrected descriptor moves the row to that descriptor's payee, unless the payee was picked in the same write. */
  async beforeUpdate(event: UpdateEvent<Transaction>): Promise<void> {
    const transaction = event.entity as Transaction | undefined;
    const before = event.databaseEntity;
    if (!(transaction?.workspaceId && before) || transaction.counterpartyName === undefined) {
      return;
    }
    if (isAdjustment(transaction) || isAdjustment(before)) {
      return;
    }
    if (transaction.payeeId !== before.payeeId) {
      return;
    }
    if (payeeKeyOf(transaction) === before.payeeKey) {
      return;
    }
    transaction.payeeId = await resolvePayeeId(event.manager, transaction.workspaceId, transaction);
    // The descriptor's own payee again: nobody chose it.
    transaction.payeeSource = null;
  }
}
