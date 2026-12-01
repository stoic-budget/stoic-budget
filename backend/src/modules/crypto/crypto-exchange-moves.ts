import { Logger } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { type Transaction, TransferPairSource } from '../../entities/transaction.entity';
import { joinLoneMove } from '../transactions/services/transfer-pair-lone-move';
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
 * The two are linked automatically only when the export names the chain
 * transfer's hash or the wallet's address, since a wrong link hides a real
 * purchase or sale. A coin, an amount and a date are not evidence: a client
 * paying 0.99 ETH the day after 1 ETH left for someone else, or a USDC salary
 * on the day USDC was withdrawn, fit just as well. Everything else is left for
 * the user. A move inside the exchange (spot to funding, Coinbase to Pro) never
 * leaves it and is no candidate, and a link the user undid is not made again.
 *
 * The chain row joins the exchange row's pair. Its leg is left `value`, so the
 * row's unique key does not change and the next sync, which reads the same
 * transfer again, finds it instead of writing it a second time. Totals already
 * read a paired row as no income or spending; the lots read a row paired with a
 * move as a move (`lotEventsFromRows`).
 */

/**
 * How close the two sides must be. A named hash is proof, so the fit may be
 * loose. A named address only says where the coins went, not which receipt
 * they are, so the fit is strict: arriving the same day or the next, never
 * before they left, at most 2% short.
 */
const BY_HASH = { days: 2, feeShare: 0.05, inOrder: false };
const BY_ADDRESS = { days: 1, feeShare: 0.02, inOrder: true };
type Fit = typeof BY_HASH;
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
  /** Chain side: the transfer's hash, lower case. */
  hash?: string;
  /** Chain side: the wallet's address, lower case. */
  address?: string;
}

/** The export's own words for the operation: before Coinbase's " — " notes. */
export function isInternalMove(text: string): boolean {
  return INTERNAL_MOVE.test(text.split(' — ')[0]);
}

/**
 * Pairs each exchange move with the one chain transfer the export names, when
 * it also fits (`BY_HASH`, `BY_ADDRESS`): same coin, the other way.
 * `rejected` holds the `pairKey`s the user unlinked. Pure, so the rule can be
 * read and tested on its own.
 */
export function matchExchangeMoves(
  exchangeMoves: MoveSide[],
  chainRows: MoveSide[],
  rejected: ReadonlySet<string> = new Set(),
): Array<{ exchange: MoveSide; chain: MoveSide }> {
  const used = new Set<string>();
  const pairs: Array<{ exchange: MoveSide; chain: MoveSide }> = [];
  for (const move of exchangeMoves.filter(move => !isInternalMove(move.text ?? ''))) {
    const named = chainRows.filter(
      row =>
        !(used.has(row.id) || rejected.has(pairKey(move.id, row.id))) && evidenceFits(move, row),
    );
    if (named.length === 1) {
      used.add(named[0].id);
      pairs.push({ exchange: move, chain: named[0] });
    }
  }
  return pairs;
}

function evidenceFits(move: MoveSide, row: MoveSide): boolean {
  const text = move.text ?? '';
  const names = (name: string | undefined) =>
    Boolean(name && name.length >= 20 && text.includes(name));
  return names(row.hash)
    ? fits(move, row, BY_HASH)
    : names(row.address) && fits(move, row, BY_ADDRESS);
}

function fits(move: MoveSide, row: MoveSide, fit: Fit): boolean {
  if (row.asset.toUpperCase() !== move.asset.toUpperCase() || row.direction === move.direction) {
    return false;
  }
  const [sent, arrived] = move.direction === 'out' ? [move, row] : [row, move];
  const gap =
    (Date.parse(`${arrived.date}T00:00:00Z`) - Date.parse(`${sent.date}T00:00:00Z`)) / DAY_MS;
  return (
    arrived.amount <= sent.amount * (1 + 1e-9) &&
    arrived.amount >= sent.amount * (1 - fit.feeShare) &&
    (!fit.inOrder || gap >= 0) &&
    Math.abs(gap) <= fit.days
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
  hash: row.hash?.toLowerCase(),
  address: row.address?.toLowerCase(),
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
    const joined = await joinLoneMove(
      repo,
      workspaceId,
      exchange.pairId as string,
      chain.id,
      TransferPairSource.AUTO,
    );
    written += joined ? 1 : 0;
  }
  return written;
}
