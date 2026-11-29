import { In } from 'typeorm';
import {
  generateTransactionFingerprint,
  numberRepeats,
} from '../../../common/utils/fingerprint.util';
import { BankName } from '../../../entities/statement.entity';
import { Transaction, TransactionType } from '../../../entities/transaction.entity';
import { statementSource } from '../../wallets/wallet-account-match';
import { createImportStatement } from '../helpers/import-statement';
import {
  detectDateOrder,
  isBlank,
  normalizeCurrencyCode,
  parseImportDate,
  parseImportNumber,
} from '../helpers/import-values';
import { resolveEnumAlias } from '../target-aliases';
import { accountOfImport, importHeader } from './import-account';
import type { ImportContext, ImportTarget, RowResult } from './target.types';

interface ParsedTx {
  index: number;
  date: string;
  amount: number;
  type: TransactionType;
  merchant: string;
  purpose: string;
  currency: string;
  categoryName: string;
  fingerprint: string;
}

/** A row dated before or after the period the import is held to. */
const outsidePeriod = (period: ImportContext['period'], date: string): boolean =>
  Boolean(period && ((period.from && date < period.from) || (period.to && date > period.to)));

/**
 * Money out (`amount`) and money in (`credit`) in separate columns, as many
 * bank exports keep them: exactly one of the two is filled, and money out
 * comes back negative. A row with both or neither filled has no amount.
 */
function splitAmount(ctx: ImportContext, row: string[]): ReturnType<typeof parseImportNumber> {
  const out = parseImportNumber(ctx.cell(row, 'amount'));
  const into = parseImportNumber(ctx.cell(row, 'credit'));
  if (Boolean(out.value) === Boolean(into.value)) {
    return { value: null, currency: null };
  }
  return out.value
    ? { value: -Math.abs(out.value), currency: out.currency }
    : { value: Math.abs(into.value ?? 0), currency: into.currency };
}

/**
 * Rows become one statement plus its transactions, exactly like converting a
 * custom table, so they show up in the statements list and can be deleted
 * together. Sign convention: a negative amount or `type = expense` is a debit.
 */
export class TransactionsTarget implements ImportTarget {
  readonly kind = 'transactions' as const;

  async run(rows: string[][], ctx: ImportContext, dryRun: boolean): Promise<RowResult[]> {
    const results: RowResult[] = [];
    const parsed: ParsedTx[] = [];
    const parsedValues: Array<{
      index: number;
      date: string;
      value: number;
      cellCurrency: string | null;
      merchant: string;
      row: string[];
    }> = [];
    const dateOrder = detectDateOrder(rows.map(row => ctx.cell(row, 'date')));
    const splitColumns = rows.some(row => !isBlank(ctx.cell(row, 'credit')));
    // Rows on either side of the period: the sheet then covers that end of it.
    const reaches = { before: false, after: false };
    // Signs of every row, those outside the period too: the sheet decides how they read.
    const signs = new Set<number>();
    for (const [index, row] of rows.entries()) {
      const date = parseImportDate(ctx.cell(row, 'date'), dateOrder);
      const { value, currency: cellCurrency } = splitColumns
        ? splitAmount(ctx, row)
        : parseImportNumber(ctx.cell(row, 'amount'));
      const merchant = ctx.cell(row, 'merchant').trim();
      if (!date) {
        results.push({ index, status: 'error', reason: 'date' });
        continue;
      }
      if (outsidePeriod(ctx.period, date)) {
        results.push({ index, status: 'skipped', reason: 'outside_period' });
        reaches.before ||= Boolean(ctx.period?.from && date < ctx.period.from);
        reaches.after ||= Boolean(ctx.period?.to && date > ctx.period.to);
        signs.add(Math.sign(value ?? 0));
        continue;
      }
      if (value === null || value === 0) {
        results.push({ index, status: 'error', reason: 'amount' });
        continue;
      }
      if (!merchant) {
        results.push({ index, status: 'error', reason: 'merchant' });
        continue;
      }
      parsedValues.push({ index, date, value, cellCurrency, merchant, row });
      signs.add(Math.sign(value));
    }
    // Without a type column the sign decides only when the file mixes signs or
    // keeps money in and out apart; an all-positive expense sheet must not turn into income.
    const mixedSigns = splitColumns || (signs.has(-1) && signs.has(1));
    for (const { index, date, value, cellCurrency, merchant, row } of parsedValues) {
      const typeAlias = resolveEnumAlias('type', ctx.cell(row, 'type'));
      const type =
        typeAlias === 'income'
          ? TransactionType.INCOME
          : typeAlias === 'expense'
            ? TransactionType.EXPENSE
            : mixedSigns && value > 0
              ? TransactionType.INCOME
              : TransactionType.EXPENSE;
      const amount = Math.abs(value);
      const currency =
        normalizeCurrencyCode(ctx.cell(row, 'currency')) ?? cellCurrency ?? ctx.currency;
      parsed.push({
        index,
        date,
        amount,
        type,
        merchant,
        purpose: ctx.cell(row, 'purpose').trim(),
        currency,
        categoryName: ctx.cell(row, 'category').trim(),
        fingerprint: '',
      });
    }

    // A sheet reaching past both ends of the period with nothing new inside it
    // still shows the period was quiet: an empty statement records that.
    const quiet =
      reaches.before && reaches.after && !results.some(result => result.status === 'error');
    const header = importHeader(ctx.headers);
    const account =
      parsed.length || (quiet && !dryRun)
        ? await accountOfImport(
            ctx,
            parsed[0]?.currency ?? ctx.currency,
            statementSource(BankName.OTHER, null, header),
          )
        : null;

    // The same row in the same account already in the workspace → skip. Repeats
    // within the file are numbered, as statement uploads do: two equal coffees are two.
    const fingerprintOf = (item: ParsedTx, accountNumber: string) =>
      generateTransactionFingerprint({
        workspaceId: ctx.workspaceId,
        accountNumber,
        date: item.date,
        amount: item.amount,
        currency: item.currency,
        direction: item.type === TransactionType.EXPENSE ? 'debit' : 'credit',
        merchant: item.merchant,
      });
    // Rows imported before the account was part of the fingerprint carry ''.
    const legacy = parsed.map(item => ({ fingerprint: fingerprintOf(item, '') }));
    numberRepeats(legacy);
    for (const item of parsed) {
      item.fingerprint = fingerprintOf(item, account?.id ?? '');
    }
    numberRepeats(parsed);
    const fingerprints = [...new Set([...parsed, ...legacy].map(item => item.fingerprint))];
    const existing = fingerprints.length
      ? await ctx.manager.getRepository(Transaction).find({
          where: { workspaceId: ctx.workspaceId, fingerprint: In(fingerprints) },
          select: {
            fingerprint: true,
            walletId: true,
          },
        })
      : [];
    const seen = new Set<string>();
    const seenLegacy = new Set<string>();
    for (const item of existing) {
      if (item.fingerprint) {
        seen.add(item.fingerprint);
        if (!item.walletId || item.walletId === account?.id) {
          seenLegacy.add(item.fingerprint);
        }
      }
    }
    const fresh: ParsedTx[] = [];
    for (const [position, item] of parsed.entries()) {
      if (seen.has(item.fingerprint) || seenLegacy.has(legacy[position].fingerprint)) {
        results.push({ index: item.index, status: 'skipped', reason: 'duplicate' });
        continue;
      }
      fresh.push(item);
    }
    if (dryRun || !(fresh.length || quiet)) {
      for (const item of fresh) {
        results.push({ index: item.index, status: 'created' });
      }
      return results.sort((a, b) => a.index - b.index);
    }

    const statement = await createImportStatement(
      ctx,
      fresh,
      header,
      account?.id ?? null,
      fresh[0]?.currency ?? ctx.currency,
      {
        from: reaches.before ? ctx.period?.from : null,
        to: reaches.after ? ctx.period?.to : null,
      },
    );
    ctx.created.push({ kind: 'statement', id: statement.id });
    const txRepo = ctx.manager.getRepository(Transaction);
    const entities: Transaction[] = [];
    for (const item of fresh) {
      const categoryId = isBlank(item.categoryName)
        ? null
        : await ctx.category(
            item.categoryName,
            item.type === TransactionType.INCOME ? 'income' : 'expense',
          );
      entities.push(
        txRepo.create({
          workspaceId: ctx.workspaceId,
          statementId: statement.id,
          transactionDate: new Date(item.date),
          counterpartyName: item.merchant,
          paymentPurpose: item.purpose,
          debit: item.type === TransactionType.EXPENSE ? item.amount : null,
          credit: item.type === TransactionType.INCOME ? item.amount : null,
          amount: item.amount,
          currency: item.currency,
          transactionType: item.type,
          categoryId,
          // Imported from a file: each row is confirmed in Review.
          isVerified: false,
          walletId: account?.id ?? null,
          ownerMemberId: account?.ownerMemberId ?? null,
          fingerprint: item.fingerprint,
        }),
      );
    }
    const saved = await txRepo.save(entities, { chunk: 500 });
    for (const [position, item] of fresh.entries()) {
      results.push({ index: item.index, status: 'created', id: saved[position]?.id });
    }
    return results.sort((a, b) => a.index - b.index);
  }
}
