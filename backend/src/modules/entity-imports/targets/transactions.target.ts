import { exceedsAmountLimit } from '../../../common/utils/currency-amount-fit.util';
import { BankName } from '../../../entities/statement.entity';
import { Transaction, TransactionType } from '../../../entities/transaction.entity';
import { setAsideTrashedHolders } from '../../transactions/helpers/set-aside-rows';
import { statementSource } from '../../wallets/wallet-account-match';
import { splitDuplicates } from '../helpers/import-duplicates';
import { createImportStatement } from '../helpers/import-statement';
import {
  currencyProblemRow,
  detectDateOrder,
  isBlank,
  normalizeCurrencyCode,
  parseImportDate,
  parseImportNumber,
} from '../helpers/import-values';
import { resolveWording } from '../money-wording';
import { accountOfImport, chosenAccount, importHeader } from './import-account';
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
function splitAmount(
  ctx: ImportContext,
  row: string[],
  preferred: string,
): ReturnType<typeof parseImportNumber> {
  const out = parseImportNumber(ctx.cell(row, 'amount'), preferred, ctx.cell(row, 'currency'));
  const into = parseImportNumber(ctx.cell(row, 'credit'), preferred, ctx.cell(row, 'currency'));
  if (Boolean(out.value) === Boolean(into.value)) {
    return { value: null, currency: null };
  }
  return out.value
    ? { ...out, value: -Math.abs(out.value) }
    : { ...into, value: Math.abs(into.value ?? 0) };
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
    const chosen = await chosenAccount(ctx);
    // "$" or "¥" in an amount reads as the account's currency when it is one of theirs.
    const preferred = chosen?.currency ?? ctx.currency;
    const dateOrder = detectDateOrder(rows.map(row => ctx.cell(row, 'date')));
    const splitColumns = rows.some(row => !isBlank(ctx.cell(row, 'credit')));
    // Rows on either side of the period: the sheet then covers that end of it.
    const reaches = { before: false, after: false };
    // Signs of every row, those outside the period too: the sheet decides how they read.
    const signs = new Set<number>();
    for (const [index, row] of rows.entries()) {
      const date = parseImportDate(ctx.cell(row, 'date'), dateOrder);
      const {
        value,
        currency: cellCurrency,
        problem,
      } = splitColumns
        ? splitAmount(ctx, row, preferred)
        : parseImportNumber(ctx.cell(row, 'amount'), preferred, ctx.cell(row, 'currency'));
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
      if (problem) {
        results.push(currencyProblemRow(index, problem));
        continue;
      }
      parsedValues.push({ index, date, value, cellCurrency, merchant, row });
      signs.add(Math.sign(value));
    }
    // Without a type column the sign decides only when the file mixes signs or
    // keeps money in and out apart; an all-positive expense sheet must not turn into income.
    const mixedSigns = splitColumns || (signs.has(-1) && signs.has(1));
    for (const { index, date, value, cellCurrency, merchant, row } of parsedValues) {
      const typeAlias = resolveWording('type', ctx.cell(row, 'type'));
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
      // Past what its currency is counted exactly in (#1725): named on its row, never booked.
      if (exceedsAmountLimit(amount, currency)) {
        results.push({ index, status: 'error', reason: 'amount_too_large' });
        continue;
      }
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
            chosen,
            parsed.length ? parsed.map(item => item.currency) : [ctx.currency],
            statementSource(BankName.OTHER, null, header),
          )
        : null;

    // The same row in the same account already in the workspace → skip.
    const { fresh, duplicates } = await splitDuplicates(ctx, parsed, account?.id ?? null);
    for (const item of duplicates) {
      results.push({ index: item.index, status: 'skipped', reason: 'duplicate' });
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
    // A row in the trash still holding a fingerprint gives it up first.
    const prints = fresh.map(item => item.fingerprint);
    await setAsideTrashedHolders(ctx.manager, ctx.workspaceId, prints);
    const saved = await txRepo.save(entities, { chunk: 500 });
    for (const [position, item] of fresh.entries()) {
      results.push({ index: item.index, status: 'created', id: saved[position]?.id });
    }
    return results.sort((a, b) => a.index - b.index);
  }
}
