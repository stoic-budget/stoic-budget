import { type Transaction, TransferPairKind } from '../../entities';
import { LEDGER_ACCOUNT_CODES } from './ledger-default-accounts';
import type { TransactionFacts } from './ledger-posting.rules';

/** What the posting rules read of a transaction, and whether it is a leg of an own transfer. */
export interface PostingFacts extends TransactionFacts {
  ownTransfer: boolean;
}

/**
 * A leg of a transfer between the user's own accounts: paired, of kind
 * `transfer` (null means that too). A reimbursement, an investment contribution
 * and a balance adjustment are pairs of another kind and keep their posting.
 */
function isOwnTransfer(tx: Pick<Transaction, 'transferPairId' | 'transferPairKind'>): boolean {
  return (
    tx.transferPairId !== null &&
    (tx.transferPairKind === null || tx.transferPairKind === TransferPairKind.TRANSFER)
  );
}

/**
 * What the posting rules read of a transaction. A leg of an own transfer moves
 * cash and is neither income nor spending, so the category a rule or a hand
 * pick gave it is ignored: it books against the transfers account instead.
 */
export function factsOf(tx: Transaction): PostingFacts {
  const ownTransfer = isOwnTransfer(tx);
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
    cryptoWalletId: tx.cryptoWalletId,
    categoryId: ownTransfer ? null : tx.categoryId,
    branchId: tx.branchId,
    ownTransfer,
  };
}

/**
 * The account a row books against when no category account (and no invoice
 * it settles) names one: the transfers account for a leg of an own transfer,
 * where both legs net to zero; Suspense for anything else uncategorised.
 */
export function counterpartFallbackCode(facts: PostingFacts): string {
  return facts.ownTransfer ? LEDGER_ACCOUNT_CODES.TRANSFERS : LEDGER_ACCOUNT_CODES.SUSPENSE;
}
