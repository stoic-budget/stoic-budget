import { type CryptoWallet, CryptoWalletKind } from '../../entities/crypto-wallet.entity';
import { type Transaction, TransactionType } from '../../entities/transaction.entity';
import type { LotEvent } from './crypto-lots';
import { ownAddressesOf } from './own-addresses';

export type LotWallet = Pick<
  CryptoWallet,
  'id' | 'address' | 'chainId' | 'balances' | 'kind' | 'createdAt'
>;

/**
 * The acquisitions and disposals in the stored rows, for the cost basis and the
 * gains report.
 *
 * A move carries coins between places the user already owns. It changes where
 * they are and nothing about what they cost, so it is no lot event: the lot
 * bought in the first place keeps its cost wherever the coins went (#695). A
 * row is a move when
 * - it says so (`crypto_leg = 'move'`: an exchange's deposit or withdrawal, or a
 *   send marked when the receiving wallet was connected);
 * - it shares a pair with such a row: the on-chain side of an exchange
 *   withdrawal or deposit (`pairExchangeMoves`);
 * - its counterparty is another of the workspace's wallets on the same chain.
 *   Read here rather than only rewritten on connect, so rows stored before the
 *   other wallet was connected count right without a backfill.
 * The gas a move paid is still a disposal of the coin it was paid in.
 */
export function lotEventsFromRows(
  rows: Transaction[],
  wallets: LotWallet[],
  ownerByWallet?: Map<string, string | null>,
): LotEvent[] {
  const chainOf = new Map(wallets.map(wallet => [wallet.id, wallet.chainId]));
  const ownAddresses = new Set(
    wallets.flatMap(wallet =>
      ownAddressesOf(wallet).map(address => `${wallet.chainId}:${address.toLowerCase()}`),
    ),
  );
  const movePairs = new Set(
    rows.flatMap(row =>
      row.cryptoLeg === 'move' && row.transferPairId ? [row.transferPairId] : [],
    ),
  );
  const isMove = (row: Transaction): boolean =>
    row.cryptoLeg === 'move' ||
    (row.transferPairId ? movePairs.has(row.transferPairId) : false) ||
    (Boolean(row.counterpartyAccount) &&
      ownAddresses.has(
        `${chainOf.get(row.cryptoWalletId as string)}:${row.counterpartyAccount?.toLowerCase()}`,
      ));

  const events: LotEvent[] = [];
  for (const row of rows) {
    const date = isoDate(row.transactionDate);
    // A transfer on a day no price is served for (#692): its coins move the lots,
    // its value is unknown.
    const priced = row.amount !== null;
    const feeFiat = Number(row.cryptoFeeFiat ?? 0);
    const amount = Number(row.cryptoAmount);
    if (amount > 0 && !isMove(row)) {
      events.push({
        asset: row.cryptoAsset as string,
        date,
        direction: row.transactionType === TransactionType.INCOME ? 'in' : 'out',
        amount,
        owner: ownerByWallet?.get(row.cryptoWalletId as string) ?? null,
        value: priced ? Math.max(Number(row.amount ?? 0) - feeFiat, 0) : null,
      });
    }
    const feeAmount = Number(row.cryptoFeeAmount ?? 0);
    if (feeAmount > 0 && row.cryptoFeeAsset) {
      events.push({
        asset: row.cryptoFeeAsset,
        date,
        direction: 'out',
        amount: feeAmount,
        value: priced ? feeFiat : null,
      });
    }
  }

  return [...events, ...manualLots(wallets)];
}

/** A hand-kept holding carries its own purchase price, and nothing else records it. */
function manualLots(wallets: LotWallet[]): LotEvent[] {
  const events: LotEvent[] = [];
  for (const wallet of wallets) {
    if (wallet.kind !== CryptoWalletKind.MANUAL) {
      continue;
    }
    for (const balance of wallet.balances ?? []) {
      if (balance.costPerUnit === undefined) {
        continue;
      }
      events.push({
        asset: balance.asset,
        date: isoDate(wallet.createdAt),
        direction: 'in',
        amount: Number(balance.amount),
        value: Number(balance.amount) * balance.costPerUnit,
      });
    }
  }

  return events;
}

function isoDate(value: Date | string): string {
  return typeof value === 'string' ? value.slice(0, 10) : value.toISOString().slice(0, 10);
}
