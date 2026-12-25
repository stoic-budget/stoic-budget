import type { Branch } from '../../../entities/branch.entity';
import type { Transaction } from '../../../entities/transaction.entity';

/**
 * The branch a row lands in when no rule names one: the one its upload named
 * (a webhook's default, the MCP tool's argument) while that is still among the
 * workspace's branches, else the first whose name the payee or purpose
 * mentions, else the oldest.
 */
export function rowBranch(
  branches: Pick<Branch, 'id' | 'name'>[],
  row: Pick<Transaction, 'counterpartyName' | 'paymentPurpose'>,
  uploadBranchId?: string | null,
): string | undefined {
  const uploaded = branches.find(branch => branch.id === uploadBranchId);
  const searchText = `${row.counterpartyName} ${row.paymentPurpose}`.toLowerCase();
  const matched = branches.find(b => searchText.includes((b.name || '').toLowerCase()));
  return (uploaded || matched || branches[0])?.id;
}
