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
 * The gas a move paid is still a disposal of the coin it was paid in, in the
 * owner's bucket of the wallet that paid it.
 *
 * With `ownerByWallet` (the per-person view), a move out of one member's wallet
 * into another member's wallet is a `carryTo` event: the receiver gets the
 * sender's lots, cost and acquisition date included (#1215). The workspace view
 * ignores it, so its totals are what they were. Only the outgoing row carries
 * the event; the incoming row of the same move stays no event.
 */
export function lotEventsFromRows(
  rows: Transaction[],
  wallets: LotWallet[],
  ownerByWallet?: Map<string, string | null>,
): LotEvent[] {
  const chainOf = new Map(wallets.map(wallet => [wallet.id, wallet.chainId]));
  const walletByAddress = new Map<string, string>(
    wallets.flatMap(wallet =>
      ownAddressesOf(wallet).map(
        address => [`${wallet.chainId}:${address.toLowerCase()}`, wallet.id] as [string, string],
      ),
    ),
  );
  const counterpartyKey = (row: Transaction): string =>
    `${chainOf.get(row.cryptoWalletId as string)}:${row.counterpartyAccount?.toLowerCase()}`;
  const movePairs = new Set(
    rows.flatMap(row =>
      row.cryptoLeg === 'move' && row.transferPairId ? [row.transferPairId] : [],
    ),
  );
  const pairedIncoming = new Map(
    rows.flatMap(row =>
      row.transferPairId && row.transactionType === TransactionType.INCOME
        ? [[row.transferPairId, row.cryptoWalletId as string] as const]
        : [],
    ),
  );
  /** The wallet a move's coins arrived in: its own address, or the paired row's wallet. */
  const receivingWallet = (row: Transaction): string | undefined =>
    walletByAddress.get(counterpartyKey(row)) ??
    (row.transferPairId ? pairedIncoming.get(row.transferPairId) : undefined);
  const isMove = (row: Transaction): boolean =>
    row.cryptoLeg === 'move' ||
    (row.transferPairId ? movePairs.has(row.transferPairId) : false) ||
    (Boolean(row.counterpartyAccount) && walletByAddress.has(counterpartyKey(row)));

  const events: LotEvent[] = [];
  for (const row of rows) {
    const date = isoDate(row.transactionDate);
    // A transfer on a day no price is served for (#692): its coins move the lots,
    // its value is unknown.
    const priced = row.amount !== null;
    const feeFiat = Number(row.cryptoFeeFiat ?? 0);
    const amount = Number(row.cryptoAmount);
    const owner = ownerByWallet?.get(row.cryptoWalletId as string) ?? null;
    const receiver = amount > 0 && isMove(row) ? receivingWallet(row) : undefined;
    const receiverOwner = receiver && ownerByWallet ? (ownerByWallet.get(receiver) ?? null) : owner;
    if (
      receiver &&
      row.transactionType !== TransactionType.INCOME &&
      receiver !== row.cryptoWalletId &&
      receiverOwner !== owner
    ) {
      events.push({
        asset: row.cryptoAsset as string,
        date,
        direction: 'out',
        amount,
        owner,
        value: null,
        carryTo: { owner: receiverOwner },
      });
    }
    if (amount > 0 && !isMove(row)) {
      events.push({
        asset: row.cryptoAsset as string,
        date,
        direction: row.transactionType === TransactionType.INCOME ? 'in' : 'out',
        amount,
        owner,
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
        owner,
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
