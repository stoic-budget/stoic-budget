'use client';

import { OwnerFilterDropdown } from '@/app/components/transactions/OwnerFilterDropdown';
import { useWorkspaceMembers } from '@/app/components/transactions/hooks/useWorkspaceMembers';
import { Select } from '@/app/components/ui/select';
import { useIntlayer } from '@/app/i18n';
import type { TransactionFilters } from '../transaction-filters';
import { useAccountOptions } from '../use-account-options';

/**
 * Account and whose-row pickers. "Whose" shows only where there is someone to
 * split with; the server already keeps other members' hidden rows out.
 */
export function AccountOwnerFilters({
  filters,
  onChange,
}: {
  filters: TransactionFilters;
  onChange: (patch: Partial<TransactionFilters>) => void;
}): React.JSX.Element | null {
  const t = useIntlayer('allTransactionsFilters');
  const accounts = useAccountOptions();
  const members = useWorkspaceMembers();

  if (accounts.length === 0 && members.length === 0) {
    return null;
  }
  return (
    <>
      {accounts.length > 0 ? (
        <div className="seneca-all-tx__filters-picker">
          <Select
            value={filters.walletId ?? ''}
            onChange={next => onChange({ walletId: next || undefined })}
            aria-label={t.account.value}
            options={[
              { value: '', label: t.anyAccount.value },
              ...accounts.map(account => ({ value: account.id, label: account.name })),
            ]}
            sx={{ minWidth: 150, backgroundColor: 'var(--card-bg)' }}
          />
        </div>
      ) : null}
      <div className="seneca-all-tx__filters-picker">
        <OwnerFilterDropdown
          members={members}
          value={filters.owner ?? null}
          onChange={owner => onChange({ owner: owner ?? undefined })}
        />
      </div>
    </>
  );
}
