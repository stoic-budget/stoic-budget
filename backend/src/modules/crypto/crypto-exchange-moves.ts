import { Logger } from '@nestjs/common';
import type { Repository } from 'typeorm';
import type { Transaction } from '../../entities/transaction.entity';
import { pairKey } from '../transactions/services/transfer-pairing.matcher';

/**
 * An exchange withdrawal and the coins arriving in the user's own wallet are one
 * move, not a sale on one side and a purchase on the other (#695). The export
 * books the withdrawal as a `move` row paired with itself; the chain booked the
 * arrival as an ordinary incoming transfer from the exchange's hot wallet, so it
 * read as income and as a second purchase at the day's price (1 ETH bought at
 * 1,000 and withdrawn when it was worth 3,000 averaged 2,000). The same holds the
 * other way, for a deposit from the wallet to the exchange.
 *
 * The two are linked automatically only on strong evidence, since a wrong link
 * hides a real purchase or sale:
 * - the export names the chain transfer's hash or the wallet's address; or
 * - exactly one chain transfer fits the move and that transfer fits no other
 *   move: same coin, the other way, arriving the same day or the next (never
 *   before it left), at most 2% short.
 * Anything weaker is left for the user to link by hand. A move inside the
 * exchange (spot to funding, Coinbase to Pro) never leaves it and is no
 * candidate, and a link the user undid is not made again.
 *
 * The chain row joins the exchange row's pair. Its leg is left `value`, so the
 * row's unique key does not change and the next sync, which reads the same
 * transfer again, finds it instead of writing it a second time. Totals already
 * read a paired row as no income or spending; the lots read a row paired with a
 * move as a move (`lotEventsFromRows`).
 */

/** Days the arrival may follow the departure, on strict matching alone. */
const STRICT_DAYS = 1;
/** What the network or the exchange may keep on the way, on strict matching alone. */
const STRICT_FEE_SHARE = 0.02;
/** With the export naming the transfer, a looser fit still links. */
const NAMED_DAYS = 2;
const NAMED_FEE_SHARE = 0.05;
const DAY_MS = 86_400_000;

/** Operations that move coins between an exchange's own accounts. */
const INTERNAL_MOVE = /\btransfer\b|\b(?:exchange|pro) (?:withdrawal|deposit)\b/i;

const logger = new Logger('CryptoExchangeMoves');

export interface MoveSide {
  id: string;
  asset: string;
  amount: number;
  direction: 'in' | 'out';
  date: string;
  pairId: string | null;
  /** Exchange side: what the export says about the row, lower case. */
  text?: string;
  /** Chain side: what the export may name, lower case (the hash, the wallet's address). */
  names?: string[];
}

/** The export's own words for the operation: before Coinbase's " — " notes. */
export function isInternalMove(text: string): boolean {
  return INTERNAL_MOVE.test(text.split(' — ')[0]);
}

/**
 * Pairs exchange moves with chain transfers on strong evidence only (see above).
 * `rejected` holds the `pairKey`s the user unlinked. Pure, so the rule can be
 * read and tested on its own.
 */
export function matchExchangeMoves(
  exchangeMoves: MoveSide[],
  chainRows: MoveSide[],
  rejected: ReadonlySet<string> = new Set(),
): Array<{ exchange: MoveSide; chain: MoveSide }> {
  const moves = exchangeMoves.filter(move => !isInternalMove(move.text ?? ''));
  const allowed = (move: MoveSide, row: MoveSide) => !rejected.has(pairKey(move.id, row.id));
  const strict = (move: MoveSide, row: MoveSide) =>
    allowed(move, row) && fits(move, row, STRICT_DAYS, STRICT_FEE_SHARE, true);
  const used = new Set<string>();
  const pairs: Array<{ exchange: MoveSide; chain: MoveSide }> = [];
  for (const move of [...moves].sort((a, b) => a.date.localeCompare(b.date))) {
    const free = chainRows.filter(row => !used.has(row.id));
    const named = free.filter(
      row =>
        allowed(move, row) &&
        fits(move, row, NAMED_DAYS, NAMED_FEE_SHARE, false) &&
        (row.names ?? []).some(name => name.length >= 20 && (move.text ?? '').includes(name)),
    );
    const candidates = free.filter(row => strict(move, row));
    const only = candidates.length === 1 ? candidates[0] : undefined;
    const chain =
      named.length === 1
        ? named[0]
        : only && moves.filter(other => strict(other, only)).length === 1
          ? only
          : undefined;
    if (chain) {
      used.add(chain.id);
      pairs.push({ exchange: move, chain });
    }
  }
  return pairs;
}

function fits(
  move: MoveSide,
  row: MoveSide,
  days: number,
  feeShare: number,
  inOrder: boolean,
): boolean {
  if (row.asset.toUpperCase() !== move.asset.toUpperCase() || row.direction === move.direction) {
    return false;
  }
  const [sent, arrived] = move.direction === 'out' ? [move, row] : [row, move];
  const gap =
    (Date.parse(`${arrived.date}T00:00:00Z`) - Date.parse(`${sent.date}T00:00:00Z`)) / DAY_MS;
  return (
    arrived.amount <= sent.amount * (1 + 1e-9) &&
    arrived.amount >= sent.amount * (1 - feeShare) &&
    (inOrder ? gap >= 0 : true) &&
    Math.abs(gap) <= days
  );
}

interface SideRow {
  id: string;
  asset: string;
  amount: string;
  type: string;
  date: string;
  pair_id: string | null;
  text: string | null;
  hash: string | null;
  address: string | null;
}

const toSide = (row: SideRow): MoveSide => ({
  id: row.id,
  asset: row.asset,
  amount: Number(row.amount),
  direction: row.type === 'income' ? 'in' : 'out',
  date: row.date,
  pairId: row.pair_id,
  text: (row.text ?? '').toLowerCase(),
  names: [row.hash, row.address].flatMap(name => (name ? [name.toLowerCase()] : [])),
});

/**
 * Finds and writes the pairs for one workspace; returns how many were written.
 * Never throws: it runs after rows are saved, and a failure here must not fail
 * the import or keep the bank pairing that follows from running.
 */
export async function pairExchangeMoves(
  repo: Repository<Transaction>,
  workspaceId: string,
): Promise<number> {
  try {
    return await writeExchangeMovePairs(repo, workspaceId);
  } catch (error) {
    logger.warn(`Exchange move pairing failed in workspace ${workspaceId}: ${String(error)}`);
    return 0;
  }
}

async function writeExchangeMovePairs(
  repo: Repository<Transaction>,
  workspaceId: string,
): Promise<number> {
  const select = `SELECT t.id, t.crypto_asset AS asset, t.crypto_amount::text AS amount,
            t.transaction_type AS type, to_char(t.transaction_date, 'YYYY-MM-DD') AS date,
            t.transfer_pair_id AS pair_id, t.payment_purpose AS text,
            t.crypto_tx_hash AS hash, w.address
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
  // A row the user took out of automatic pairing (`rejected`) stays out.
  const chainRows: SideRow[] = await repo.query(
    `${select} AND w.kind = 'onchain' AND t.crypto_leg = 'value' AND t.transfer_pair_id IS NULL
        AND t.transfer_pair_source IS DISTINCT FROM 'rejected'`,
    [workspaceId],
  );
  const rejections: Array<{ low: string; high: string }> = await repo.query(
    'SELECT tx_low_id AS low, tx_high_id AS high FROM transfer_pair_rejections WHERE workspace_id = $1',
    [workspaceId],
  );
  const rejected = new Set(rejections.map(row => pairKey(row.low, row.high)));

  let written = 0;
  for (const { exchange, chain } of matchExchangeMoves(
    exchangeMoves.map(toSide),
    chainRows.map(toSide),
    rejected,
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
