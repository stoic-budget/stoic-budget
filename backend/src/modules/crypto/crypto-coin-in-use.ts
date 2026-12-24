import type { EntityManager } from 'typeorm';
import { CryptoWallet, CryptoWalletKind } from '../../entities/crypto-wallet.entity';
import { addDecimals } from './crypto-transfer.mapper';

/**
 * True when something in the workspace is booked at the coin `ticker` means now, so the
 * coin cannot be swapped for another: a stored row, a row waiting for a rate (it was
 * priced), a row waiting for its price (its coin was known), a manual holding, or an
 * exchange balance beyond the rows still waiting for a coin to be picked. Those rows
 * are the only thing that does not block: they are booked at no coin yet.
 *
 * Deleting the exchange account and its rows clears all of it, which is how a wrong
 * coin is put right: delete, pick the right coin, import again.
 */
export async function tickerInUse(
  manager: EntityManager,
  workspaceId: string,
  ticker: string,
): Promise<boolean> {
  const stored: unknown[] = await manager.query(
    `SELECT 1 FROM transactions
      WHERE workspace_id = $1 AND crypto_wallet_id IS NOT NULL AND crypto_asset = $2
      LIMIT 1`,
    [workspaceId, ticker],
  );
  if (stored.length > 0) return true;

  const wallets = await manager.find(CryptoWallet, {
    where: { workspaceId },
    select: { id: true, kind: true, balances: true, awaitingRate: true, awaitingCoin: true },
  });
  return wallets.some(wallet => {
    if ((wallet.awaitingRate ?? []).some(row => row.asset === ticker)) return true;
    const coinRows = (wallet.awaitingCoin ?? []).filter(row => row.asset === ticker);
    if (coinRows.some(row => row.coinId)) return true;
    const held = (wallet.balances ?? []).find(balance => balance.asset === ticker)?.amount;
    if (held === undefined || Number(held) === 0) return false;
    if (wallet.kind !== CryptoWalletKind.EXCHANGE) return true;
    const waiting = coinRows.reduce((sum, row) => addDecimals(sum, plain(row.entry.amount)), '0');
    return Number(held) !== Number(waiting);
  });
}

/** An amount as decimal text: `String(1e-7)` is "1e-7". */
function plain(amount: number): string {
  const text = String(amount);
  return text.includes('e') ? amount.toFixed(18) : text;
}
