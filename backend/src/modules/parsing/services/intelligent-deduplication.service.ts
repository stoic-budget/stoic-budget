import { Injectable, Logger } from '@nestjs/common';
import { comparableWords } from '../../../common/utils/payee-key.util';
import { Transaction } from '../../../entities/transaction.entity';
import { ImportConfigService } from '../../import/config/import.config';
import { ParsedTransaction } from '../interfaces/parsed-statement.interface';

/**
 * Enum for recommended actions when conflicts are detected
 */
export enum ConflictAction {
  KEEP_EXISTING = 'keep_existing',
  REPLACE = 'replace',
  MERGE = 'merge',
  MANUAL_REVIEW = 'manual_review',
}

/**
 * Result of tolerant matching between two transactions
 */
export interface MatchResult {
  isMatch: boolean;
  confidence: number; // 0-1
  matchType: 'exact' | 'fuzzy_date' | 'fuzzy_amount' | 'fuzzy_text' | 'combined';
  details: {
    dateDiff?: number; // days difference
    amountDiff?: number; // percentage difference
    textSimilarity?: number; // 0-1 similarity score
  };
}

/**
 * Represents a conflict between a new transaction and an existing one
 */
export interface ConflictGroup {
  newTransaction: ParsedTransaction;
  existingTransaction: Transaction;
  confidence: number; // 0-1
  matchType: 'exact' | 'fuzzy_date' | 'fuzzy_amount' | 'fuzzy_text' | 'combined';
  recommendedAction: ConflictAction;
  details: {
    dateDiff?: number; // days difference
    amountDiff?: number; // percentage difference
    textSimilarity?: number; // 0-1 similarity score
  };
}

@Injectable()
export class IntelligentDeduplicationService {
  private readonly logger = new Logger(IntelligentDeduplicationService.name);

  constructor(private readonly importConfigService: ImportConfigService) {}

  private calculateStringSimilarity(str1: string, str2: string): number {
    // Levenshtein distance (simplified implementation)
    const longer = str1.length > str2.length ? str1 : str2;
    const shorter = str1.length > str2.length ? str2 : str1;

    if (longer.length === 0) {
      return 1;
    }
    if (shorter.length === 0) {
      return 0;
    }

    const distance = this.levenshteinDistance(longer, shorter);
    return (longer.length - distance) / longer.length;
  }

  private levenshteinDistance(str1: string, str2: string): number {
    const matrix = Array(str2.length + 1)
      .fill(null)
      .map(() => Array(str1.length + 1).fill(null));

    for (let i = 0; i <= str1.length; i++) {
      matrix[0][i] = i;
    }

    for (let j = 0; j <= str2.length; j++) {
      matrix[j][0] = j;
    }

    for (let j = 1; j <= str2.length; j++) {
      for (let i = 1; i <= str1.length; i++) {
        if (str1[i - 1] === str2[j - 1]) {
          matrix[j][i] = matrix[j - 1][i - 1];
        } else {
          matrix[j][i] = Math.min(
            matrix[j - 1][i - 1] + 1,
            matrix[j][i - 1] + 1,
            matrix[j - 1][i] + 1,
          );
        }
      }
    }

    return matrix[str2.length][str1.length];
  }

  /**
   * Detect conflicts between new transactions and existing transactions using tolerant matching.
   * This method compares parsed transactions from a new statement against already-stored transactions
   * in the database to identify potential duplicates with fuzzy matching rules.
   *
   * @param newTransactions Array of parsed transactions from newly uploaded statement
   * @param existingTransactions Array of transaction entities already in the database
   * @returns Array of conflict groups with recommended actions
   */
  async detectConflicts(
    newTransactions: ParsedTransaction[],
    existingTransactions: Transaction[],
  ): Promise<ConflictGroup[]> {
    this.logger.log(
      `Detecting conflicts between ${newTransactions.length} new and ${existingTransactions.length} existing transactions`,
    );

    const conflictGroups: ConflictGroup[] = [];

    // Get configuration values for tolerant matching
    const dateToleranceDays = this.importConfigService.getDedupDateToleranceDays();
    const amountTolerancePercent = this.importConfigService.getDedupAmountTolerancePercent();
    const textSimilarityThreshold = this.importConfigService.getDedupTextSimilarityThreshold();

    this.logger.debug(
      `Using tolerances: date=${dateToleranceDays} days, amount=${amountTolerancePercent}%, text=${textSimilarityThreshold}`,
    );

    // Compare each new transaction against all existing transactions
    for (const newTx of newTransactions) {
      for (const existingTx of existingTransactions) {
        const matchResult = this.applyTolerantRules(newTx, existingTx);

        if (matchResult.isMatch) {
          // Determine recommended action based on confidence and match type
          const recommendedAction = this.determineRecommendedAction(matchResult);

          const conflict: ConflictGroup = {
            newTransaction: newTx,
            existingTransaction: existingTx,
            confidence: matchResult.confidence,
            matchType: matchResult.matchType,
            recommendedAction,
            details: matchResult.details,
          };

          conflictGroups.push(conflict);

          this.logger.debug(
            `Conflict detected: ${matchResult.matchType} (confidence: ${matchResult.confidence.toFixed(3)}, action: ${recommendedAction})`,
          );

          // Break after first match to avoid multiple conflicts for the same new transaction
          break;
        }
      }
    }

    this.logger.log(
      `Detected ${conflictGroups.length} conflicts out of ${newTransactions.length} new transactions`,
    );

    return conflictGroups;
  }

  /**
   * A charge and its refund, or amounts in two different currencies, can land
   * within the same date/amount tolerance window without being the same
   * transaction. Direction only blocks a match when both sides commit to one
   * (missing debit/credit data falls through rather than blocking); currency
   * only blocks when both sides specify one.
   */
  private hasDirectionOrCurrencyMismatch(
    transaction1: ParsedTransaction,
    transaction2: ParsedTransaction | Transaction,
  ): boolean {
    const direction1 =
      transaction1.debit && transaction1.debit > 0
        ? 'debit'
        : transaction1.credit && transaction1.credit > 0
          ? 'credit'
          : null;
    const direction2 =
      transaction2.debit && transaction2.debit > 0
        ? 'debit'
        : transaction2.credit && transaction2.credit > 0
          ? 'credit'
          : null;
    if (direction1 && direction2 && direction1 !== direction2) {
      return true;
    }

    const currency1 = transaction1.currency?.trim().toUpperCase();
    const currency2 = transaction2.currency?.trim().toUpperCase();
    return Boolean(currency1 && currency2 && currency1 !== currency2);
  }

  /**
   * Apply tolerant matching rules to compare two transactions.
   * Uses configurable tolerances for date shifts, amount variations, and text similarity.
   *
   * @param transaction1 First transaction (typically new/parsed transaction)
   * @param transaction2 Second transaction (typically existing transaction)
   * @returns Match result with confidence score and details
   */
  applyTolerantRules(
    transaction1: ParsedTransaction,
    transaction2: ParsedTransaction | Transaction,
  ): MatchResult {
    const dateToleranceDays = this.importConfigService.getDedupDateToleranceDays();
    const amountTolerancePercent = this.importConfigService.getDedupAmountTolerancePercent();
    const textSimilarityThreshold = this.importConfigService.getDedupTextSimilarityThreshold();

    const result: MatchResult = {
      isMatch: false,
      confidence: 0,
      matchType: 'exact',
      details: {},
    };

    // 1. Check date tolerance (±N days)
    const dateDiff = this.calculateDateDifferenceInDays(
      transaction1.transactionDate,
      transaction2.transactionDate,
    );
    result.details.dateDiff = dateDiff;

    const dateMatches = dateDiff <= dateToleranceDays;

    if (!dateMatches) {
      // If dates don't match within tolerance, this is not a match
      return result;
    }

    // 2. Check amount tolerance (±N%)
    const amount1 = transaction1.debit || transaction1.credit || 0;
    const amount2 =
      transaction2.debit || transaction2.credit || (transaction2 as Transaction).amount || 0;

    const amountDiff = this.calculateAmountDifferencePercent(amount1, amount2);
    result.details.amountDiff = amountDiff;

    const amountMatches = amountDiff <= amountTolerancePercent;

    if (!amountMatches) {
      // If amounts don't match within tolerance, this is not a match
      return result;
    }

    if (this.hasDirectionOrCurrencyMismatch(transaction1, transaction2)) {
      return result;
    }

    // 3. Check text similarity for merchant/counterparty name and payment purpose; a
    // placeholder payee ("Unknown") with the name in the purpose reads as that name (#1775).
    const words1 = comparableWords(transaction1);
    const words2 = comparableWords(transaction2);
    const merchantSimilarity = this.calculateStringSimilarity(words1.name, words2.name);
    const purposeSimilarity = this.calculateStringSimilarity(words1.rest, words2.rest);

    // Average text similarity across both fields
    const textSimilarity = (merchantSimilarity + purposeSimilarity) / 2;
    result.details.textSimilarity = textSimilarity;

    const textMatches = textSimilarity >= textSimilarityThreshold;

    // 4. Determine overall match type and confidence
    const exactDate = dateDiff === 0;
    const exactAmount = amountDiff === 0;
    const exactText = textSimilarity === 1.0;

    if (exactDate && exactAmount && exactText) {
      // Perfect exact match
      result.isMatch = true;
      result.confidence = 1.0;
      result.matchType = 'exact';
    } else if (dateMatches && amountMatches && textMatches) {
      // All criteria match within tolerances - determine primary match type
      if (!exactDate && exactAmount && exactText) {
        // Only date is fuzzy
        result.isMatch = true;
        result.confidence = this.calculateCombinedConfidence(dateDiff, amountDiff, textSimilarity);
        result.matchType = 'fuzzy_date';
      } else if (exactDate && !exactAmount && exactText) {
        // Only amount is fuzzy
        result.isMatch = true;
        result.confidence = this.calculateCombinedConfidence(dateDiff, amountDiff, textSimilarity);
        result.matchType = 'fuzzy_amount';
      } else if (exactDate && exactAmount && !exactText) {
        // Only text is fuzzy
        result.isMatch = true;
        result.confidence = this.calculateCombinedConfidence(dateDiff, amountDiff, textSimilarity);
        result.matchType = 'fuzzy_text';
      } else {
        // Multiple fields are fuzzy
        result.isMatch = true;
        result.confidence = this.calculateCombinedConfidence(dateDiff, amountDiff, textSimilarity);
        result.matchType = 'combined';
      }
    }

    return result;
  }

  /**
   * Calculate the difference between two dates in days
   */
  private calculateDateDifferenceInDays(date1: Date | string, date2: Date | string): number {
    // `transactions.transaction_date` is a `date` column, which TypeORM hands
    // back as a 'YYYY-MM-DD' string, not a Date.
    const time1 = new Date(date1).getTime();
    const time2 = new Date(date2).getTime();
    const diffMs = Math.abs(time1 - time2);
    return Math.floor(diffMs / (1000 * 60 * 60 * 24));
  }

  /**
   * Calculate the percentage difference between two amounts
   */
  private calculateAmountDifferencePercent(amount1: number, amount2: number): number {
    if (amount1 === 0 && amount2 === 0) {
      return 0;
    }

    const maxAmount = Math.max(Math.abs(amount1), Math.abs(amount2));
    if (maxAmount === 0) {
      return 0;
    }

    const diff = Math.abs(amount1 - amount2);
    return (diff / maxAmount) * 100;
  }

  /**
   * Calculate combined confidence score based on date, amount, and text matching
   * Higher confidence when differences are smaller
   */
  private calculateCombinedConfidence(
    dateDiff: number,
    amountDiff: number,
    textSimilarity: number,
  ): number {
    const dateToleranceDays = this.importConfigService.getDedupDateToleranceDays();
    const amountTolerancePercent = this.importConfigService.getDedupAmountTolerancePercent();

    // Normalize each component to 0-1 scale
    // Date score: decreases linearly with days difference
    const dateScore = Math.max(0, 1 - dateDiff / Math.max(dateToleranceDays, 1));

    // Amount score: decreases linearly with percentage difference
    const amountScore = Math.max(0, 1 - amountDiff / Math.max(amountTolerancePercent, 1));

    // Text similarity is already 0-1

    // Weighted average: date (30%), amount (40%), text (30%)
    const confidence = dateScore * 0.3 + amountScore * 0.4 + textSimilarity * 0.3;

    return Math.min(1.0, Math.max(0, confidence));
  }

  /**
   * Determine recommended action based on match result
   */
  private determineRecommendedAction(matchResult: MatchResult): ConflictAction {
    const autoResolveThreshold = this.importConfigService.getConflictAutoResolveThreshold();

    // Exact matches: keep existing
    if (matchResult.matchType === 'exact' && matchResult.confidence >= 0.99) {
      return ConflictAction.KEEP_EXISTING;
    }

    // High confidence fuzzy matches
    if (matchResult.confidence >= autoResolveThreshold) {
      // If only date differs slightly, likely a correction - replace
      if (matchResult.matchType === 'fuzzy_date') {
        return ConflictAction.REPLACE;
      }

      // If only amount differs slightly, likely pending vs. final - merge or replace
      if (matchResult.matchType === 'fuzzy_amount') {
        return ConflictAction.MERGE;
      }

      // If only text differs, likely formatting differences - keep existing
      if (matchResult.matchType === 'fuzzy_text') {
        return ConflictAction.KEEP_EXISTING;
      }

      // Combined fuzzy matches with high confidence - manual review
      return ConflictAction.MANUAL_REVIEW;
    }

    // Medium confidence: always manual review
    if (matchResult.confidence >= 0.75) {
      return ConflictAction.MANUAL_REVIEW;
    }

    // Low confidence: manual review (shouldn't happen as match wouldn't be detected)
    return ConflictAction.MANUAL_REVIEW;
  }
}
