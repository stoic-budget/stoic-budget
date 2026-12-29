import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, type FindOptionsWhere, In, Like, type Repository } from 'typeorm';
import { comparableWords } from '../../common/utils/payee-key.util';
import { Transaction } from '../../entities';
import { ImportConfigService } from '../import/config/import.config';
import type { ParsedTransaction } from '../parsing/interfaces/parsed-statement.interface';
import { IntelligentDeduplicationService } from '../parsing/services/intelligent-deduplication.service';
import type { BankSyncAccountSetting } from './bank-sync.config';
import { DAY_MS } from './bank-sync-health';
import { providerRowKey } from './bank-sync-ofx.util';
import type { BankSyncTransaction } from './bank-sync-provider.interface';

/**
 * Postgres hands back `date` columns as strings and `decimal` columns as
 * strings, so a stored row has to be coerced before it can be compared with a
 * freshly parsed one. Skipping this is a silent failure: the comparison throws
 * on the date, or quietly scores every amount as different.
 */
export function asComparable(row: Transaction): ParsedTransaction {
  const toNumber = (value: number | string | null): number | undefined => {
    if (value === null || value === '') return undefined;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  };
  return {
    transactionDate: new Date(row.transactionDate),
    counterpartyName: row.counterpartyName ?? '',
    paymentPurpose: row.paymentPurpose ?? '',
    debit: toNumber(row.debit),
    credit: toNumber(row.credit),
    currency: row.currency,
  };
}

/** The provider's row in the shape the tolerant comparison expects. */
export function asParsedTransaction(row: BankSyncTransaction, currency: string): ParsedTransaction {
  const name = row.payee || row.description || row.memo || '';
  return {
    transactionDate: row.posted,
    counterpartyName: name,
    paymentPurpose: row.memo || row.description || name,
    debit: row.amount < 0 ? Math.abs(row.amount) : undefined,
    credit: row.amount >= 0 ? row.amount : undefined,
    currency,
  };
}

/**
 * The words of a row's text, as the tolerant score compares them, and the tokens
 * with a digit in them (numbers, codes), apart.
 */
function wordsAndCodes(row: ParsedTransaction): { words: string; codes: string } {
  const { name, rest } = comparableWords(row);
  const tokens = `${name} ${rest}`.toLowerCase().split(/\s+/);
  const isCode = (token: string) => /\d/.test(token);
  return {
    words: tokens.filter(token => token && !isCode(token)).join(' '),
    codes: tokens.filter(isCode).join(' '),
  };
}

/**
 * Two rows whose texts agree word for word but carry different numbers or codes
 * ("Taxi 12" and "Taxi 13", "Parking zone A1" and "B2", "Metro line 4" and "7")
 * are two purchases: the number is what tells them apart. The tolerant score
 * still rates them alike, and where a match drops a row without asking, that
 * would lose a real payment. A row with no code on one side is left to the score.
 */
function toldApartByCodes(a: ParsedTransaction, b: ParsedTransaction): boolean {
  const first = wordsAndCodes(a);
  const second = wordsAndCodes(b);
  return (
    first.words === second.words &&
    first.codes !== '' &&
    second.codes !== '' &&
    first.codes !== second.codes
  );
}

/** The tolerant comparison, for a step that acts on a match without asking anyone. */
export function isSameRowSilently(
  deduplication: IntelligentDeduplicationService,
  incoming: ParsedTransaction,
  stored: ParsedTransaction,
): boolean {
  return (
    deduplication.applyTolerantRules(incoming, stored).isMatch &&
    !toldApartByCodes(incoming, stored)
  );
}

/**
 * Drops pulled rows the workspace already holds, in two passes.
 *
 * The provider's own id catches a re-pull of the same feed. It does not catch
 * the two cases that actually corrupt data: a feed moved to another provider,
 * which numbers the same purchase differently, and a bank that renumbers a
 * row when it moves from pending to booked. Those need the same tolerant
 * comparison a re-uploaded statement gets, so this reuses it rather than
 * inventing a second notion of "same transaction".
 */
@Injectable()
export class BankSyncDedupeService {
  constructor(
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    private readonly deduplication: IntelligentDeduplicationService,
    private readonly importConfig: ImportConfigService,
  ) {}

  async withoutKnownRows(
    workspaceId: string,
    account: BankSyncAccountSetting,
    rows: BankSyncTransaction[],
    currency: string,
    /** Every row the provider listed in this pull, those settled as pending rows too. */
    listed: BankSyncTransaction[] = rows,
  ): Promise<BankSyncTransaction[]> {
    if (rows.length === 0) return rows;
    const byId = await this.withoutKnownIds(workspaceId, account.id, rows);
    if (byId.length === 0) return byId;
    const answered = new Set(listed.map(row => providerRowKey(account.id, row.id)));
    // Scoped to the account: its wallet, or without one the rows it sent before.
    // Matching across the whole workspace would drop honest look-alikes from
    // other accounts. Skipping it would let a renumbered row count twice, since
    // import counts a row under a new id beside an alike one (two fares).
    const prefix = providerRowKey(account.id, '');
    const scope = account.walletId
      ? { walletId: account.walletId }
      : { documentNumber: Like(`${prefix.replace(/[\\%_]/g, '\\$&')}%`) };
    return this.withoutTolerantMatches(workspaceId, scope, byId, answered, currency);
  }

  private async withoutKnownIds(
    workspaceId: string,
    accountId: string,
    rows: BankSyncTransaction[],
  ): Promise<BankSyncTransaction[]> {
    const known = new Set<string>();
    const ids = rows.map(row => providerRowKey(accountId, row.id));
    for (let offset = 0; offset < ids.length; offset += 500) {
      const existing = await this.transactionRepository.find({
        where: { workspaceId, documentNumber: In(ids.slice(offset, offset + 500)) },
        select: { documentNumber: true },
      });
      for (const row of existing) {
        if (row.documentNumber) known.add(row.documentNumber);
      }
    }
    return rows.filter(row => !known.has(providerRowKey(accountId, row.id)));
  }

  private async withoutTolerantMatches(
    workspaceId: string,
    scope: FindOptionsWhere<Transaction>,
    rows: BankSyncTransaction[],
    answered: Set<string>,
    currency: string,
  ): Promise<BankSyncTransaction[]> {
    const tolerance = this.importConfig.getDedupDateToleranceDays();
    const times = rows.map(row => row.posted.getTime());
    const from = new Date(Math.min(...times) - tolerance * DAY_MS);
    const to = new Date(Math.max(...times) + tolerance * DAY_MS);
    const existing = await this.transactionRepository.find({
      where: { ...scope, workspaceId, transactionDate: Between(from, to) },
    });
    // A stored row the provider still lists under its own id is a different
    // purchase, however alike: the same fare twice in three days is two fares.
    const stored = existing
      .filter(row => !(row.documentNumber && answered.has(row.documentNumber)))
      .map(row => ({ id: row.id, pending: row.isPending, parsed: asComparable(row) }));
    if (stored.length === 0) return rows;

    const claimed = new Set<string>();
    return rows.filter(row => {
      const parsed = asParsedTransaction(row, currency);
      const match = stored.find(candidate => {
        if (claimed.has(candidate.id)) return false;
        // A pending row is no booked copy: it would hide the booked row, which
        // alone counts. A pending row may stand for a pending one, though.
        if (candidate.pending && !row.pending) return false;
        return isSameRowSilently(this.deduplication, parsed, candidate.parsed);
      });
      if (!match) return true;
      // One stored row can only account for one incoming row.
      claimed.add(match.id);
      return false;
    });
  }
}
