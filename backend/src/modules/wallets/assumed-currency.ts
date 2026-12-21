import { type EntityManager, In } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import type { Statement } from '../../entities/statement.entity';
import { Transaction } from '../../entities/transaction.entity';
import { normalizeCurrencyCode } from '../exchange-rates/currency-converter';

type Held = Pick<Statement, 'id' | 'currency' | 'parsingDetails'>;

/**
 * A file that printed no currency was read in the workspace's: that was a guess,
 * not something the file said (#1574). Only such a guess gives way to the account's.
 */
export const currencyWasAssumed = (statement: Pick<Held, 'parsingDetails'>): boolean =>
  statement.parsingDetails?.metadataExtracted?.currencyAssumed === true;

/**
 * The first statement that cannot go into an account of `walletCurrency`: one
 * whose file names another currency, or whose rows are not all in the
 * statement's own (re-labelling would hide a mixed file) or are in a filed return.
 */
export async function foreignStatement(
  manager: EntityManager,
  statements: readonly Held[],
  walletCurrency: string,
  workspaceId: string,
): Promise<Held | undefined> {
  for (const statement of statements) {
    const own = normalizeCurrencyCode(statement.currency);
    if (own === walletCurrency) {
      continue;
    }
    if (!currencyWasAssumed(statement)) {
      return statement;
    }
    const [mixed] = await manager.query(
      `SELECT 1 FROM transactions
        WHERE statement_id = $1 AND workspace_id = $2 AND (UPPER(currency) <> $3 OR tax_locked) LIMIT 1`,
      [statement.id, workspaceId, own],
    );
    if (mixed) {
      return statement;
    }
  }
  return undefined;
}

/** Puts statements whose currency was a guess, and their rows, in the account's currency. */
export async function adoptAccountCurrency(
  manager: EntityManager,
  statements: readonly Held[],
  walletCurrency: string,
  workspaceId: string,
): Promise<void> {
  const guessed = statements.filter(
    statement =>
      currencyWasAssumed(statement) && normalizeCurrencyCode(statement.currency) !== walletCurrency,
  );
  if (guessed.length === 0) {
    return;
  }
  const ids = guessed.map(statement => statement.id);
  await manager.update(Transaction, { statementId: In(ids), workspaceId }, {
    currency: walletCurrency,
  } as QueryDeepPartialEntity<Transaction>);
  // In SQL, from what is stored now: a copy read before the transaction would put an
  // earlier currency (or warning) back. The guess is settled: it is the account's now.
  await manager.query(
    `UPDATE statements SET currency = $1::text,
            parsing_details = COALESCE(parsing_details, '{}'::jsonb) || jsonb_build_object(
              'metadataExtracted',
              COALESCE(parsing_details->'metadataExtracted', '{}'::jsonb)
                || jsonb_build_object('currency', $1::text, 'currencyAssumed', false))
      WHERE id = ANY($2::uuid[]) AND workspace_id = $3`,
    [walletCurrency, ids, workspaceId],
  );
}
