import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, Repository } from 'typeorm';
import { generateTransactionFingerprint } from '../../../common/utils/fingerprint.util';
import { Transaction, TransactionType } from '../../../entities/transaction.entity';

/**
 * Service for generating and managing transaction fingerprints.
 * Fingerprints are used for duplicate detection across import sessions.
 */
@Injectable()
export class TransactionFingerprintService {
  constructor(
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
  ) {}

  /**
   * Generates a stable fingerprint for a transaction.
   * Returns first 32 characters of SHA-256 hash for storage efficiency.
   *
   * @param transaction Transaction entity or partial transaction data
   * @param accountNumber Optional account number (if not in transaction)
   * @returns Fingerprint string (32 hex characters)
   */
  generateFingerprint(
    transaction: Partial<Transaction> & {
      workspaceId: string | null;
      transactionDate: Date;
      amount: number | null;
      debit?: number | null;
      credit?: number | null;
      currency: string;
      transactionType?: TransactionType;
      counterpartyName: string;
      /** Read in place of the counterparty when the parser named one (`ParsedTransaction`). */
      fingerprintMerchant?: string;
    },
    accountNumber?: string,
  ): string {
    // Determine direction from debit/credit or transactionType
    let direction: 'debit' | 'credit';
    if (transaction.debit != null && transaction.debit > 0) {
      direction = 'debit';
    } else if (transaction.credit != null && transaction.credit > 0) {
      direction = 'credit';
    } else if (transaction.transactionType === TransactionType.EXPENSE) {
      direction = 'debit';
    } else {
      direction = 'credit';
    }

    // Use the absolute amount value (debit or credit)
    const amount = transaction.debit || transaction.credit || transaction.amount || 0;

    return generateTransactionFingerprint({
      workspaceId: transaction.workspaceId || '',
      accountNumber: accountNumber || '',
      date: transaction.transactionDate,
      amount,
      currency: transaction.currency,
      direction,
      merchant: transaction.fingerprintMerchant || transaction.counterpartyName,
    });
  }

  /**
   * Finds all transactions matching a list of fingerprints within a workspace.
   * Useful for batch duplicate detection.
   *
   * @param workspaceId Workspace ID to search within
   * @param fingerprints Array of fingerprints to match
   * @returns Array of matching transactions
   */
  async findByFingerprints(workspaceId: string, fingerprints: string[]): Promise<Transaction[]> {
    if (fingerprints.length === 0) {
      return [];
    }

    return (
      this.transactionRepository
        .createQueryBuilder('transaction')
        .where('transaction.workspaceId = :workspaceId', { workspaceId })
        .andWhere('transaction.fingerprint IN (:...fingerprints)', { fingerprints })
        // The live row, never a copy: a repeat is flagged against the original.
        .andWhere('transaction.isDuplicate = false')
        .getMany()
    );
  }

  /**
   * Finds candidate transactions within a date and amount window for fuzzy matching.
   *
   * @param workspaceId Workspace ID to search within
   * @param dateRange Date window for candidate search
   * @param amountRanges Amount ranges to include
   * @param limit Maximum number of candidates to return
   * @returns Array of candidate transactions
   */
  async findCandidatesByWindow(
    workspaceId: string,
    dateRange: { start: Date; end: Date },
    amountRanges: Array<{ min: number; max: number }>,
    limit = 1000,
  ): Promise<Transaction[]> {
    if (!workspaceId || amountRanges.length === 0) {
      return [];
    }

    return (
      this.transactionRepository
        .createQueryBuilder('transaction')
        .where('transaction.workspaceId = :workspaceId', { workspaceId })
        .andWhere('transaction.transactionDate BETWEEN :start AND :end', {
          start: dateRange.start,
          end: dateRange.end,
        })
        .andWhere(
          new Brackets(qb => {
            amountRanges.forEach((range, i) => {
              qb.orWhere(`transaction.amount BETWEEN :min${i} AND :max${i}`, {
                [`min${i}`]: range.min,
                [`max${i}`]: range.max,
              });
            });
          }),
        )
        // Deterministic order: without it, which rows survive a `take(limit)`
        // truncation is arbitrary and can vary between calls with identical input.
        .orderBy('transaction.transactionDate', 'DESC')
        .take(limit)
        .getMany()
    );
  }
}
