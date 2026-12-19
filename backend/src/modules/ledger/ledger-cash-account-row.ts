import type { Repository } from 'typeorm';
import {
  type LedgerAccount,
  LedgerAccountType,
  NormalBalance,
} from '../../entities/ledger-account.entity';
import { LEDGER_ACCOUNT_CODES } from './ledger-default-accounts';

type CashAccountMatch =
  | { statementAccountKey: string }
  | { walletId: string }
  | { cryptoWalletId: string };

/** The row of a cash account: owed under Liabilities (a card, a loan), held anywhere else. */
const kindUnder = (parentCode: string | null) =>
  parentCode === LEDGER_ACCOUNT_CODES.LIABILITIES
    ? { accountType: LedgerAccountType.LIABILITY, normalBalance: NormalBalance.CREDIT }
    : { accountType: LedgerAccountType.ASSET, normalBalance: NormalBalance.DEBIT };

export function cashAccountRow(
  workspaceId: string,
  parentId: string | null,
  code: string,
  name: string,
  currency: string | null,
  match: CashAccountMatch,
  parentCode: string | null,
) {
  return {
    workspaceId,
    parentId,
    code,
    name: name.slice(0, 255),
    ...kindUnder(parentCode),
    currency: currency?.toUpperCase() ?? null,
    isPostable: true,
    isSystem: false,
    ...match,
  };
}

/**
 * A wallet's account follows the wallet's type: one that became a card or a
 * loan (or stopped being one) moves between Cash and Liabilities. Its entries
 * stay as they are; only the side the reports read it on changes.
 */
export async function settleAccountKind(
  accounts: Repository<LedgerAccount>,
  existing: Pick<LedgerAccount, 'id' | 'accountType'>,
  parentId: string | undefined,
  parentCode: string | null,
): Promise<void> {
  // No parent code: a statement that does not know its wallet leaves the account where it is.
  if (!(parentId && parentCode)) {
    return;
  }
  const wanted = kindUnder(parentCode);
  if (existing.accountType === wanted.accountType) {
    return;
  }
  await accounts.update(existing.id, { parentId, ...wanted });
}
