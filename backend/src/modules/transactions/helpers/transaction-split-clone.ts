import { type Transaction, TransactionCategorySource } from '../../../entities/transaction.entity';

/**
 * Builds the sibling template: every column a split part inherits verbatim from
 * the row it was split from. An allowlist, so a newly added column is inherited
 * only once someone decides it should be.
 *
 * Excluded on purpose: `id` and the createdAt/updatedAt timestamps; the loaded
 * relation objects (category, wallet, branch, ...), so saving a part never
 * cascades into them; the per-part money columns (amount/debit/credit/
 * amountForeign) and the split markers, which `split()` assigns itself;
 * `fingerprint`, which stays on part 0 alone (a new part is no bank's row); and the
 * duplicate-flag columns and `isPending`, unreachable because a flagged or a
 * pending row cannot be split (`assertSplittable`).
 */
export function cloneForSplit(source: Transaction): Partial<Transaction> {
  return {
    workspaceId: source.workspaceId,
    statementId: source.statementId,
    transactionDate: source.transactionDate,
    documentNumber: source.documentNumber,
    counterpartyName: source.counterpartyName,
    counterpartyBin: source.counterpartyBin,
    counterpartyAccount: source.counterpartyAccount,
    counterpartyBank: source.counterpartyBank,
    // A crypto transfer's parts keep its address key (see cryptoPayeeKey);
    // any other row's key is derived again from the descriptor.
    payeeKey: source.payeeKey,
    counterpartyCountry: source.counterpartyCountry,
    counterpartyVatId: source.counterpartyVatId,
    currency: source.currency,
    exchangeRate: source.exchangeRate,
    paymentPurpose: source.paymentPurpose,
    paymentType: source.paymentType,
    categoryId: source.categoryId,
    categorySource: source.categorySource,
    categoryReason: source.categoryReason,
    // The rate carries over, but never the assessed figures: those belong to
    // the pre-split amount, and copying them onto each part would multiply
    // the transaction's tax by the number of parts. `split()` re-assesses
    // every part from its own amount and category instead.
    taxRateId: source.taxRateId,
    taxSource: source.taxSource,
    branchId: source.branchId,
    walletId: source.walletId,
    // Each part starts on the same person as the whole; splitting a shared
    // purchase between two people is done by reassigning the parts afterwards.
    ownerMemberId: source.ownerMemberId,
    // A private row's parts stay private, each keeping the real category behind the Private one.
    isPrivate: source.isPrivate,
    privateCategoryId: source.privateCategoryId,
    article: source.article,
    activityType: source.activityType,
    vendorNormalized: source.vendorNormalized,
    categoryHint: source.categoryHint,
    transactionNature: source.transactionNature,
    taxDetected: source.taxDetected,
    enrichmentConfidence: source.enrichmentConfidence,
    transactionType: source.transactionType,
    comments: source.comments,
    isVerified: source.isVerified,
    // A row left out of budgets stays out in every part, so a split never
    // changes a budget or report total.
    excludedFromBudgets: source.excludedFromBudgets,
    movedToOwnAccount: source.movedToOwnAccount,
    ownAccountName: source.ownAccountName,
    importSessionId: source.importSessionId,
    // Every part of split interest stays the payment's: it counts, follows and
    // goes with the payment as the whole did (loans/loan-interest-row).
    loanInterestOfId: source.loanInterestOfId,
    // A crypto row's parts stay crypto rows of the same wallet, and keep the person's tick, so
    // each part counts (or not) as the whole did: a split never moves a figure. The on-chain
    // identity (hash, asset, leg) stays on part 0 alone, as the fingerprint does.
    cryptoWalletId: source.cryptoWalletId,
    countsAsFlow: source.countsAsFlow,
  };
}

/**
 * A part's own category, else what it inherited. A private row stays in the
 * Private category for everyone; the part's own goes behind it, for its owner.
 */
export function applyPartCategory(
  row: Transaction,
  categoryId: string | null | undefined,
  isPrivate: boolean,
): void {
  if (!categoryId) {
    return;
  }
  if (isPrivate) {
    row.privateCategoryId = categoryId;
  } else if (categoryId !== row.categoryId) {
    row.categoryId = categoryId;
    row.categorySource = TransactionCategorySource.MANUAL;
    row.categoryReason = null;
  }
}
