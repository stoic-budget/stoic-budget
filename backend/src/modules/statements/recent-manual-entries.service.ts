import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import type { RecentManualEntry } from '../../contracts';
import { Transaction, TransactionType } from '../../entities/transaction.entity';

export const RECENT_MANUAL_ENTRY_LIMIT = 5;
/** Rows read before repeats are folded: enough to find five distinct ones among habitual entries. */
const SCAN_ROWS = 60;

/**
 * The caller's latest hand-made expenses, each distinct entry once. "Hand-made"
 * is the statement the manual form wrote; "own" is that statement's author, so
 * another member's entries never show. Rows the form's Duplicate refuses
 * (private, split, transfer, investment, crypto) are left out the same way.
 */
@Injectable()
export class RecentManualEntriesService {
  constructor(
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
  ) {}

  async list(userId: string, workspaceId: string): Promise<RecentManualEntry[]> {
    const rows = await this.transactionRepository
      .createQueryBuilder('t')
      .innerJoin('t.statement', 's')
      .where('t.workspaceId = :workspaceId', { workspaceId })
      .andWhere('s.workspaceId = :workspaceId', { workspaceId })
      .andWhere('s.userId = :userId', { userId })
      .andWhere('s.deletedAt IS NULL')
      .andWhere("s.parsingDetails ->> 'detectedBy' = 'manual-expense'")
      .andWhere('t.transactionType = :type', { type: TransactionType.EXPENSE })
      .andWhere('t.isPrivate = false')
      .andWhere('t.transferPairId IS NULL')
      .andWhere('t.investmentAccountId IS NULL')
      .andWhere('t.splitGroupId IS NULL')
      .andWhere('t.cryptoWalletId IS NULL')
      .orderBy('t.createdAt', 'DESC')
      .limit(SCAN_ROWS)
      .getMany();

    const seen = new Set<string>();
    const entries: RecentManualEntry[] = [];
    for (const row of rows) {
      if (row.debit == null) {
        continue;
      }
      const entry: RecentManualEntry = {
        merchant: row.counterpartyName,
        description: row.paymentPurpose ?? '',
        // A plain decimal, never `1e-7`, which the contract would refuse.
        amount: Number(row.debit)
          .toFixed(8)
          .replace(/\.?0+$/, ''),
        currency: row.currency,
        categoryId: row.categoryId ?? null,
        walletId: row.walletId ?? null,
      };
      const key = JSON.stringify(entry);
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      entries.push(entry);
      if (entries.length === RECENT_MANUAL_ENTRY_LIMIT) {
        break;
      }
    }
    return entries;
  }
}
