import type { Repository } from 'typeorm';
import type { CryptoWallet } from '../../entities/crypto-wallet.entity';
import type { Transaction } from '../../entities/transaction.entity';
import type { ExchangeEntry, ExchangeName } from './crypto-exchange-csv';
import { addDecimals } from './crypto-transfer.mapper';

interface EarnRow {
  asset: string;
  day: string;
  operation: string;
  amount: string;
  incoming: boolean;
}

/**
 * A Binance Simple Earn subscription or redemption. The coins stay in the account, and an export
 * of the Spot account states one side of it only, so neither row counts as it stands: see
 * `redeemedBeyond`.
 */
export function isSimpleEarn(exchange: ExchangeName, entry: ExchangeEntry): boolean {
  return (
    exchange === 'Binance' && /^simple earn .*(subscription|redemption)/i.test(entry.description)
  );
}

const isRedemption = (row: EarnRow) => /redemption/i.test(row.operation);
const isEarnSide = (row: EarnRow) =>
  (isRedemption(row) && !row.incoming) || (/subscription/i.test(row.operation) && row.incoming);

/**
 * The coins redemptions bring back beyond what the files show going into Earn: an export that
 * starts after the subscription holds them in the redemption row only. Each coin's Simple Earn
 * rows are walked by day, a day's redemptions last: subscriptions and Simple Earn rewards are
 * what Earn is known to hold, and only what a redemption returns above that is added.
 *
 * Only the Spot side is walked (a subscription leaving, a redemption arriving): some files also
 * state the Earn side with the opposite sign, which would count the move twice.
 */
export async function redeemedBeyond(
  transactions: Repository<Transaction>,
  wallet: CryptoWallet,
  unstored: ExchangeEntry[],
): Promise<Map<string, string>> {
  const beyond = new Map<string, string>();
  if (wallet.label !== 'Binance') return beyond;
  // The document number is the file's own row: date|operation|coin|change.
  // Only moves: a subscription or redemption still stored as a trade counts in the balance.
  const stored: EarnRow[] = await transactions.query(
    `SELECT "crypto_asset" AS "asset", split_part("document_number", '|', 1) AS "day",
            split_part("document_number", '|', 2) AS "operation",
            "crypto_amount"::text AS "amount",
            "transaction_type" = 'income' AS "incoming"
       FROM "transactions"
      WHERE "workspace_id" = $1 AND "crypto_wallet_id" = $2
        AND "crypto_asset" IS NOT NULL AND NOT "is_duplicate"
        AND "crypto_tx_hash" LIKE 'csv:binance:%'
        AND "document_number" ~* '^[0-9-]{10}\\|simple earn '
        AND ("crypto_leg" = 'move' OR "document_number" !~* 'subscription|redemption')`,
    [wallet.workspaceId, wallet.id],
  );
  const waiting = unstored
    .filter(entry => /^simple earn /i.test(entry.description))
    .map(entry => ({
      asset: entry.asset,
      day: entry.date,
      operation: entry.description,
      amount: String(Math.abs(entry.amount)),
      incoming: entry.amount > 0,
    }));
  const rows = [...stored, ...waiting]
    .filter(
      row => /subscription|redemption|interest|reward/i.test(row.operation) && !isEarnSide(row),
    )
    .sort(
      (a, b) => a.day.localeCompare(b.day) || Number(isRedemption(a)) - Number(isRedemption(b)),
    );
  const inEarn = new Map<string, string>();
  for (const row of rows) {
    const held = inEarn.get(row.asset) ?? '0';
    if (!isRedemption(row)) {
      inEarn.set(row.asset, addDecimals(held, row.amount));
      continue;
    }
    const left = addDecimals(held, `-${row.amount}`);
    const short = left.startsWith('-');
    inEarn.set(row.asset, short ? '0' : left);
    if (short) beyond.set(row.asset, addDecimals(beyond.get(row.asset) ?? '0', left.slice(1)));
  }
  return beyond;
}
