import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntitySubscriberInterface, InsertEvent } from 'typeorm';
import { Category, CategoryType } from '../../entities/category.entity';
import { Transaction, TransactionType } from '../../entities/transaction.entity';
import { Wallet } from '../../entities/wallet.entity';
import { ensurePrivateCategory } from '../categories/private-category';

/**
 * A new row of an account whose owner keeps it private is born hidden from the
 * other members: what `applyPrivacy` does when the owner presses "Hide from the
 * others", done at the moment the row is written, in the same object, so
 * nothing that reads the row afterwards in the same request (a notification,
 * the audit trail, the answer) ever sees the payee of a row meant to be hidden.
 *
 * It sits on the insert rather than at each way in (statement, SMS, manual
 * entry, bank sync, an app import): a new way in is private from its first
 * day. Only a row still owned by the account's owner is hidden; a rule that
 * handed the row to someone else, and the legs of a transfer, are left alone.
 */
@Injectable()
export class PrivateAccountRowsSubscriber implements EntitySubscriberInterface<Transaction> {
  constructor(@InjectDataSource() dataSource: DataSource) {
    // First in line: the payee subscriber must see the row already hidden, or
    // it would put the payee's name on the Payees page for everyone.
    dataSource.subscribers.unshift(this);
  }

  listenTo() {
    return Transaction;
  }

  async beforeInsert(event: InsertEvent<Transaction>): Promise<void> {
    const row = event.entity;
    if (!(row?.workspaceId && row.walletId && row.ownerMemberId) || row.isPrivate) {
      return;
    }
    if (row.transferPairId || row.transferPairKind || row.cryptoWalletId) {
      return;
    }
    const wallet = await event.manager.getRepository(Wallet).findOne({
      where: { id: row.walletId, workspaceId: row.workspaceId },
      select: { ownerMemberId: true, keepPrivate: true },
    });
    if (!wallet?.keepPrivate || wallet.ownerMemberId !== row.ownerMemberId) {
      return;
    }
    const isIncome =
      row.transactionType === TransactionType.INCOME ||
      (!row.transactionType && !row.debit && Number(row.credit) > 0);
    const privateCategory = await ensurePrivateCategory(
      event.manager.getRepository(Category),
      row.workspaceId,
      isIncome ? CategoryType.INCOME : CategoryType.EXPENSE,
    );
    row.isPrivate = true;
    row.privateCategoryId = row.categoryId ?? row.category?.id ?? null;
    row.categoryId = privateCategory.id;
    // A loaded relation wins over the column on save.
    if (row.category) row.category = privateCategory;
  }
}
