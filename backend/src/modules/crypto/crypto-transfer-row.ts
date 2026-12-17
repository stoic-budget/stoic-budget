import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { cryptoPayeeKey } from '../../common/utils/crypto-payee-key';
import { roundToScale } from '../../common/utils/money.util';
import type { CryptoWallet } from '../../entities/crypto-wallet.entity';
import { type Transaction, TransactionType } from '../../entities/transaction.entity';
import { CHAIN_NAMES } from './crypto.constants';
import type { ChainTransfer } from './crypto-transfer.mapper';

/** A fee folded onto a transfer, priced in USD. */
export interface PricedFee {
  asset: string;
  amount: string;
  usdValue: number;
}

/** What a transfer was worth on its day: the coin's USD price, USD to the workspace currency, its fee. */
export interface TransferPrice {
  usdPrice: number;
  usdRate: number;
  fee: PricedFee | null;
}

/**
 * The ledger row for one chain transfer. `price` is null when no price exists for
 * the transfer's day — older than the free price source serves (#692). The row is
 * still written, without an amount and saying so, rather than dropped: the coins
 * did move, and the cost basis must know a purchase it cannot price exists.
 *
 * Synced rows are written confirmed. The chain is the source of truth for them:
 * unlike a bank import there is nothing to correct — only a category to pick —
 * and an unconfirmed row counts nowhere, which used to keep every crypto figure
 * at zero until the user clicked through hundreds of Review cards.
 */
export function transferRow(
  wallet: CryptoWallet,
  transfer: ChainTransfer,
  currency: string,
  price: TransferPrice | null,
): QueryDeepPartialEntity<Transaction> {
  const fee = price?.fee ?? null;
  const fiatAmount = price
    ? roundToScale(
        (Number(transfer.amount) * price.usdPrice + (fee?.usdValue ?? 0)) * price.usdRate,
      )
    : null;
  const feeFiat = price && fee ? roundToScale(fee.usdValue * price.usdRate) : null;
  const isIncome = transfer.direction === 'in';
  const counterpartyAccount = transfer.counterparty || null;
  const counterpartyBank = CHAIN_NAMES[wallet.chainId] ?? 'Blockchain';
  return {
    workspaceId: wallet.workspaceId,
    cryptoWalletId: wallet.id,
    cryptoAsset: transfer.asset,
    cryptoAmount: transfer.amount,
    cryptoTxHash: transfer.hash,
    cryptoLeg: transfer.leg ?? 'value',
    cryptoFeeAmount: fee?.amount ?? null,
    cryptoFeeAsset: fee?.asset ?? null,
    cryptoFeeFiat: feeFiat,
    transactionDate: new Date(transfer.timestamp * 1000),
    counterpartyName: shortenAddress(transfer.counterparty) || 'Unknown address',
    counterpartyAccount,
    counterpartyBank,
    // A query-builder insert skips the entity's own hook that derives it.
    payeeKey: cryptoPayeeKey({ cryptoWalletId: wallet.id, counterpartyAccount, counterpartyBank }),
    paymentPurpose: price
      ? describeTransfer(transfer)
      : `${describeTransfer(transfer)} · no price for this date`,
    amount: fiatAmount,
    debit: isIncome ? null : fiatAmount,
    credit: isIncome ? fiatAmount : null,
    currency,
    transactionType: isIncome ? TransactionType.INCOME : TransactionType.EXPENSE,
    documentNumber: transfer.hash,
    isVerified: true,
  };
}

/**
 * What the row says it is. A fee leg is named a fee, a swap leg is named a trade,
 * so the ledger does not read "received 1200 USDC" for money that was never income.
 */
function describeTransfer(transfer: ChainTransfer): string {
  if (transfer.leg === 'fee') {
    return `Network fee ${transfer.amount} ${transfer.asset}`;
  }
  if (transfer.isTrade) {
    return transfer.direction === 'in'
      ? `Received ${transfer.amount} ${transfer.asset} in a swap`
      : `Swapped ${transfer.amount} ${transfer.asset}`;
  }
  const verb = transfer.direction === 'in' ? 'Received' : 'Sent';
  const fee = transfer.fee ? ` (fee ${transfer.fee.amount} ${transfer.fee.asset})` : '';
  return `${verb} ${transfer.amount} ${transfer.asset}${fee}`;
}

function shortenAddress(address: string): string {
  if (!address) {
    return '';
  }
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}
