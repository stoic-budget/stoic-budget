import type { Repository } from 'typeorm';
import type { Transaction } from '../../entities/transaction.entity';

/**
 * An exchange withdrawal and the coins arriving in the user's own wallet are one
 * move, not a sale on one side and a purchase on the other (#695). The export
 * books the withdrawal as a `move` row paired with itself; the chain booked the
 * arrival as an ordinary incoming transfer from the exchange's hot wallet, so it
 * read as income and as a second purchase at the day's price (1 ETH bought at
 * 1,000 and withdrawn when it was worth 3,000 averaged 2,000). The same holds the
 * other way, for a deposit from the wallet to the exchange.
 *
 * The chain row joins the exchange row's pair. Its leg is left `value`, so the
 * row's unique key does not change and the next sync, which reads the same
 * transfer again, finds it instead of writing it a second time. Totals already
 * read a paired row as no income or spending; the lots read a row paired with a
 * move as a move (`lotEventsFromRows`).
 */

/** How far apart the two sides' dates may be: the exchange books the day it sent. */
const WINDOW_DAYS = 2;
/** What the network or the exchange may keep on the way: the arrival is at most this much smaller. */
const FEE_SHARE = 0.05;
const DAY_MS = 86_400_000;

export interface MoveSide {
  id: string;
  asset: string;
  amount: number;
  direction: 'in' | 'out';
  date: string;
  pairId: string | null;
}

/**
 * Pairs each exchange move with one chain transfer of the same coin going the
 * other way, close in date, arriving with at most the fee missing. Closest date
 * first, then closest amount. Pure, so the rule can be read and tested alone.
 */
export function matchExchangeMoves(
  exchangeMoves: MoveSide[],
  chainRows: MoveSide[],
): Array<{ exchange: MoveSide; chain: MoveSide }> {
  const used = new Set<string>();
  const pairs: Array<{ exchange: MoveSide; chain: MoveSide }> = [];
  for (const move of [...exchangeMoves].sort((a, b) => a.date.localeCompare(b.date))) {
    const candidates = chainRows.filter(row => !used.has(row.id) && fits(move, row));
    const best = candidates.sort(
      (a, b) =>
        daysApart(a.date, move.date) - daysApart(b.date, move.date) ||
        Math.abs(a.amount - move.amount) - Math.abs(b.amount - move.amount),
    )[0];
    if (best) {
      used.add(best.id);
      pairs.push({ exchange: move, chain: best });
    }
  }
  return pairs;
}

function fits(move: MoveSide, row: MoveSide): boolean {
  if (row.asset.toUpperCase() !== move.asset.toUpperCase() || row.direction === move.direction) {
    return false;
  }
  const [sent, arrived] = move.direction === 'out' ? [move, row] : [row, move];
  return (
    arrived.amount <= sent.amount * (1 + 1e-9) &&
    arrived.amount >= sent.amount * (1 - FEE_SHARE) &&
    daysApart(move.date, row.date) <= WINDOW_DAYS
  );
}

function daysApart(a: string, b: string): number {
  return Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DAY_MS;
}

interface SideRow {
  id: string;
  asset: string;
  amount: string;
  type: string;
  date: string;
  pair_id: string | null;
}

const toSide = (row: SideRow): MoveSide => ({
  id: row.id,
  asset: row.asset,
  amount: Number(row.amount),
  direction: row.type === 'income' ? 'in' : 'out',
  date: row.date,
  pairId: row.pair_id,
});

/** Finds and writes the pairs for one workspace; returns how many were written. */
export async function pairExchangeMoves(
  repo: Repository<Transaction>,
  workspaceId: string,
): Promise<number> {
  const select = `SELECT t.id, t.crypto_asset AS asset, t.crypto_amount::text AS amount,
            t.transaction_type AS type, to_char(t.transaction_date, 'YYYY-MM-DD') AS date,
            t.transfer_pair_id AS pair_id
       FROM transactions t
       JOIN crypto_wallets w ON w.id = t.crypto_wallet_id AND w.workspace_id = t.workspace_id
      WHERE t.workspace_id = $1 AND t.crypto_asset IS NOT NULL AND t.crypto_amount IS NOT NULL
        AND t.is_duplicate = false`;
  // An exchange move still alone in its pair: nothing matched it yet.
  const exchangeMoves: SideRow[] = await repo.query(
    `${select} AND w.kind = 'exchange' AND t.crypto_leg = 'move' AND t.transfer_pair_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM transactions o WHERE o.workspace_id = t.workspace_id
                          AND o.transfer_pair_id = t.transfer_pair_id AND o.id <> t.id)`,
    [workspaceId],
  );
  if (exchangeMoves.length === 0) {
    return 0;
  }
  const chainRows: SideRow[] = await repo.query(
    `${select} AND w.kind = 'onchain' AND t.crypto_leg = 'value' AND t.transfer_pair_id IS NULL`,
    [workspaceId],
  );

  let written = 0;
  for (const { exchange, chain } of matchExchangeMoves(
    exchangeMoves.map(toSide),
    chainRows.map(toSide),
  )) {
    const [, affected] = await repo.query(
      `UPDATE transactions
          SET transfer_pair_id = $1, transfer_pair_source = 'auto', transfer_pair_kind = 'transfer'
        WHERE id = $2 AND workspace_id = $3 AND transfer_pair_id IS NULL`,
      [exchange.pairId, chain.id, workspaceId],
    );
    written += Number(affected) || 0;
  }
  return written;
}
