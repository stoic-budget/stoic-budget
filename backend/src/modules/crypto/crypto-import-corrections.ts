import type { Repository } from 'typeorm';
import type { CryptoWallet } from '../../entities/crypto-wallet.entity';
import { Transaction, TransactionType } from '../../entities/transaction.entity';
import type { ExchangeEntry, ExchangeName } from './crypto-exchange-csv';
import { isReward } from './crypto-rewards';

/** What a correction changed on a row, for the audit record. */
export interface Correction {
  before: RowReading;
  after: RowReading;
}
type RowReading = Pick<Transaction, 'id' | 'cryptoLeg' | 'cryptoAsset' | 'cryptoReward'>;

/**
 * A row this file's entry was stored as before, found by its reference (the file row's hash)
 * and direction in the exchange's own wallet; the coin may have been stored under another code
 * (`ETH2` for ETH). Its kind is put right in place: a second row would double it, as the leg and
 * the coin are part of the unique key.
 *
 * Only what the import itself decided changes: the leg, the coin, the reward flag and the pair
 * of one that keeps a move out of every total. Category, note and "Count in income and spending"
 * stay. Returns null when nothing is stored for the entry, else what changed, if anything.
 */
export async function correctStored(
  transactions: Repository<Transaction>,
  wallet: CryptoWallet,
  entry: ExchangeEntry,
  exchange: ExchangeName,
  cryptoTxHash: string,
): Promise<{ correction?: Correction } | null> {
  const row = await transactions.findOne({
    where: {
      workspaceId: wallet.workspaceId,
      cryptoWalletId: wallet.id,
      cryptoTxHash,
      transactionType: entry.amount > 0 ? TransactionType.INCOME : TransactionType.EXPENSE,
    },
  });
  if (!row) return null;

  const reward = isReward(exchange, entry);
  const toMove = entry.kind === 'move' && row.cryptoLeg === 'value';
  const toReward = reward && row.cryptoLeg === 'move';
  const renamed = row.cryptoAsset !== entry.asset;
  // A move corrected while the person had it ticked was left without its pair; unticked since,
  // it would read as spending. `pairAlone` still leaves alone what the person has set.
  const unpaired = entry.kind === 'move' && row.cryptoLeg === 'move' && !row.transferPairId;
  const rewrites = toMove || toReward || renamed || (reward && !row.cryptoReward);
  if (!(rewrites || unpaired)) return {};
  const before = {
    id: row.id,
    cryptoLeg: row.cryptoLeg,
    cryptoAsset: row.cryptoAsset,
    cryptoReward: row.cryptoReward,
  };
  const after = {
    id: row.id,
    cryptoLeg: toMove ? ('move' as const) : toReward ? ('value' as const) : row.cryptoLeg,
    cryptoAsset: entry.asset,
    // A move is never a reward, whatever its stored wording made the migration think.
    cryptoReward: reward || (row.cryptoReward && !toMove),
  };
  // One transaction: a move left without its pair would read as spending, and the next
  // import, finding the leg already right, would not pair it.
  const changed = await transactions.manager.transaction(async manager => {
    const rows = manager.getRepository(Transaction);
    const { id, ...changes } = after;
    await rows.update({ id, workspaceId: wallet.workspaceId }, changes);
    const paired = (toMove || unpaired) && (await pairAlone(rows, wallet.workspaceId, row.id));
    if (toReward) await unpairAlone(rows, wallet.workspaceId, row.id);
    return rewrites || paired;
  });
  // A row the person keeps ticked stays unpaired, and every re-import would count it again.
  return changed ? { correction: { before, after } } : {};
}

/**
 * The pair of one a move is booked with, unless the person has said what the row is: ticked it
 * to count (pairing would clear the tick), linked it to a bill or a repayment, split it, or
 * unlinked it. One statement, so a tick made meanwhile is seen.
 */
async function pairAlone(
  transactions: Repository<Transaction>,
  workspaceId: string,
  id: string,
): Promise<boolean> {
  const [, paired]: [unknown, number] = await transactions.query(
    `UPDATE transactions t
        SET transfer_pair_id = gen_random_uuid(), transfer_pair_source = 'auto',
            transfer_pair_kind = 'transfer'
      WHERE t.id = $1 AND t.workspace_id = $2 AND t.transfer_pair_id IS NULL
        AND NOT t.counts_as_flow AND t.reimbursement_of_id IS NULL AND t.split_group_id IS NULL
        AND t.transfer_pair_source IS DISTINCT FROM 'rejected'
        AND NOT EXISTS (SELECT 1 FROM transactions r WHERE r.workspace_id = $2
                          AND r.reimbursement_of_id = t.id)
        AND NOT EXISTS (SELECT 1 FROM payable_payments p WHERE p.transaction_id = t.id)
        AND NOT EXISTS (SELECT 1 FROM payables b WHERE b.linked_transaction_id = t.id
                          AND b.deleted_at IS NULL)`,
    [id, workspaceId],
  );
  return paired > 0;
}

/** A reward that was stored as a move leaves its pair of one; a pair with another row stays. */
async function unpairAlone(
  transactions: Repository<Transaction>,
  workspaceId: string,
  id: string,
): Promise<void> {
  await transactions.query(
    `UPDATE transactions t
        SET transfer_pair_id = NULL, transfer_pair_source = NULL, transfer_pair_kind = NULL
      WHERE t.id = $1 AND t.workspace_id = $2 AND t.transfer_pair_source = 'auto'
        AND NOT EXISTS (SELECT 1 FROM transactions o WHERE o.workspace_id = $2
                          AND o.transfer_pair_id = t.transfer_pair_id AND o.id <> t.id)`,
    [id, workspaceId],
  );
}
