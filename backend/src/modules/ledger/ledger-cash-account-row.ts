import { LedgerAccountType, NormalBalance } from '../../entities/ledger-account.entity';
import { LEDGER_ACCOUNT_CODES } from './ledger-default-accounts';

type CashAccountMatch =
  | { statementAccountKey: string }
  | { walletId: string }
  | { cryptoWalletId: string };

/** The row of a cash account: owed under Liabilities (a card, a loan), held anywhere else. */
export function cashAccountRow(
  workspaceId: string,
  parentId: string | null,
  code: string,
  name: string,
  currency: string | null,
  match: CashAccountMatch,
  parentCode: string,
) {
  const owed = parentCode === LEDGER_ACCOUNT_CODES.LIABILITIES;
  return {
    workspaceId,
    parentId,
    code,
    name: name.slice(0, 255),
    accountType: owed ? LedgerAccountType.LIABILITY : LedgerAccountType.ASSET,
    normalBalance: owed ? NormalBalance.CREDIT : NormalBalance.DEBIT,
    currency: currency?.toUpperCase() ?? null,
    isPostable: true,
    isSystem: false,
    ...match,
  };
}
