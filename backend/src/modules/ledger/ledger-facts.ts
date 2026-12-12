import { Not, type Repository } from 'typeorm';
import { type Transaction, TransferPairKind } from '../../entities';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { ownCurrency } from '../exchange-rates/own-currency';
import { LEDGER_ACCOUNT_CODES } from './ledger-default-accounts';
import type { TransactionFacts } from './ledger-posting.rules';

/** What the posting rules read of a transaction, and whether it is a leg of an own transfer. */
export interface PostingFacts extends TransactionFacts {
  ownTransfer: boolean;
}

/**
 * Paired, of kind `transfer` (null means that too). A reimbursement, an
 * investment contribution and a balance adjustment are pairs of another kind
 * and keep their posting.
 */
function isTransferPair(tx: Pick<Transaction, 'transferPairId' | 'transferPairKind'>): boolean {
  return (
    tx.transferPairId !== null &&
    (tx.transferPairKind === null || tx.transferPairKind === TransferPairKind.TRANSFER)
  );
}

/**
 * What the posting rules read of a transaction, as stored. `ownTransfer` only
 * says the row is in a transfer pair; `postingFactsOf` decides what it books.
 */
export function factsOf(tx: Transaction): PostingFacts {
  return {
    transactionType: tx.transactionType,
    amount: tx.amount,
    debit: tx.debit,
    credit: tx.credit,
    taxAmount: tx.taxAmount,
    taxReverseCharge: tx.taxReverseCharge,
    taxNotionalAmount: tx.taxNotionalAmount,
    isDuplicate: tx.isDuplicate,
    isVerified: tx.isVerified,
    isPending: tx.isPending,
    currency: tx.currency,
    cryptoWalletId: tx.cryptoWalletId,
    categoryId: tx.categoryId,
    branchId: tx.branchId,
    ownTransfer: isTransferPair(tx),
  };
}

/**
 * The facts a row is booked by. A leg of a transfer between own accounts
 * whose other leg exists moves cash and is neither income nor spending, so
 * its category and tax are ignored (the VAT return leaves paired rows out
 * too) and it books against the transfers account, where the two legs net to
 * zero. A pair of one (a crypto move, a trade leg) has no other leg to net
 * against and keeps its ordinary posting.
 */
export async function postingFactsOf(
  transactions: Repository<Transaction>,
  tx: Transaction,
): Promise<PostingFacts> {
  const facts = factsOf(tx);
  const ownTransfer =
    facts.ownTransfer &&
    (await transactions.exists({
      where: {
        workspaceId: tx.workspaceId,
        transferPairId: tx.transferPairId ?? '',
        id: Not(tx.id),
      },
    }));
  if (!ownTransfer) {
    return { ...facts, ownTransfer: false };
  }
  return {
    ...facts,
    categoryId: null,
    taxAmount: null,
    taxReverseCharge: false,
    taxNotionalAmount: null,
    ownTransfer,
  };
}

/**
 * The account a row books against when no category account (and no invoice
 * it settles) names one: the transfers account for a leg of an own transfer,
 * Suspense for anything else uncategorised — and for a transfer leg too in a
 * workspace whose chart has no system transfers account (its code was taken
 * by an account the user made before the system one existed).
 */
export function counterpartFallback(facts: PostingFacts, system: Record<string, string>): string {
  return (
    (facts.ownTransfer && system[LEDGER_ACCOUNT_CODES.TRANSFERS]) ||
    system[LEDGER_ACCOUNT_CODES.SUSPENSE]
  );
}

/**
 * The currency a row is booked in: the code it carries, else the workspace's own (converted to the
 * ledger's base afterwards). A write, so a failed read of the workspace currency fails the posting.
 */
export function bookedCurrency(
  rates: Pick<ExchangeRatesService, 'workspaceCurrency'>,
  tx: Pick<Transaction, 'workspaceId' | 'currency'>,
): Promise<string> {
  return ownCurrency(rates, tx.workspaceId, tx.currency, true);
}
