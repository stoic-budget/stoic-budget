'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import { useState } from 'react';
import { SetRateLink } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import { Plus } from '@/app/components/icons';
import { useQuickActions } from '@/app/components/mobile/quick-actions-store';
import { EmptyState } from '@/app/components/ui/EmptyState';
import { CoinsLineIcon } from '@/app/components/ui/empty-state-icons';
import { LoadError } from '@/app/components/ui/load-error';
import { PageTitle } from '@/app/components/ui/page-title';
import { PrivateAmount } from '@/app/components/ui/private-amount';
import { ReadOnlyHint } from '@/app/components/versions/ReadOnlyHint';
import { useIntlayer, useLocale } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import { tokens } from '@/lib/theme-tokens';
import {
  ACCOUNT_GROUPS,
  type AccountGroup,
  accountGroupOf,
  isDebtType,
  maskedAccountNumber,
} from './account-types';
import { AccountFormDrawer } from './components/AccountFormDrawer';
import { AccountRow } from './components/AccountRow';
import { AccountsSkeleton } from './components/AccountsSkeleton';
import {
  type FoundAccount,
  FoundStatements,
  findAccounts,
  openingBalanceOf,
} from './components/FoundStatements';
import { LinkStatementsDrawer } from './components/LinkStatementsDrawer';
import { useAccountLabels } from './components/use-account-labels';
import {
  type Account,
  type AccountForm,
  emptyAccountForm,
  useAccountMutations,
  useAccounts,
} from './hooks/useAccounts';

const cardStyle = {
  border: '1px solid var(--border)',
  borderRadius: tokens.radius.md,
  background: 'var(--card)',
  padding: 4,
  display: 'grid',
} as const;

/**
 * "On accounts €12,340 · Outside accounts €900 · Owed €1,200": one calm line instead of a row of
 * KPI cards. On accounts is what the listed active accounts outside Debts add up to, plus what
 * overpaid cards and loans hold, named right after it (what they owe is under Owed). The money no
 * account holds sits beside it, not inside it, so neither reads as part of the other when one is
 * negative.
 */
function Summary({
  summary,
  mayBeOverpaid,
}: {
  summary: NonNullable<ReturnType<typeof useAccounts>['summary']>;
  /** A card or loan is past zero, or has no balance yet: the overpaid line may have a figure. */
  mayBeOverpaid: boolean;
}): React.JSX.Element {
  const t = useIntlayer('accountsPage');
  const { locale } = useLocale();
  const money = (value: number) =>
    formatMoney(value, summary.currency, locale, { fractionDigits: 0 });
  const figure = {
    fontWeight: 500,
    fontVariantNumeric: 'tabular-nums',
    color: 'var(--foreground)',
  };
  // `assets` holds the outside money too; without it, it is the money on the accounts,
  // overpaid cards and loans included.
  const onAccounts =
    summary.assets === null || summary.outsideAccounts === null
      ? null
      : summary.assets - summary.outsideAccounts;
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 15 }}>
        <span style={{ color: 'var(--text-muted)' }}>
          {t.summaryAssets}{' '}
          <PrivateAmount>
            <span style={figure}>{onAccounts === null ? '—' : money(onAccounts)}</span>
          </PrivateAmount>
        </span>
        {((summary.overpaidDebts ?? 0) > 0 ||
          (summary.overpaidDebts === null && mayBeOverpaid)) && (
          <span style={{ color: 'var(--text-muted)' }}>
            {t.summaryOverpaid}{' '}
            <PrivateAmount>
              <span style={figure}>
                {summary.overpaidDebts == null ? '—' : money(summary.overpaidDebts)}
              </span>
            </PrivateAmount>
          </span>
        )}
        {summary.outsideAccounts !== 0 && (
          <span style={{ color: 'var(--text-muted)' }}>
            {t.summaryOutside}{' '}
            <PrivateAmount>
              <span style={figure}>
                {summary.outsideAccounts === null ? '—' : money(summary.outsideAccounts)}
              </span>
            </PrivateAmount>
          </span>
        )}
        {(summary.debts === null || summary.debts > 0) && (
          <span style={{ color: 'var(--text-muted)' }}>
            {t.summaryDebts}{' '}
            <PrivateAmount>
              <span style={figure}>{summary.debts === null ? '—' : money(summary.debts)}</span>
            </PrivateAmount>
          </span>
        )}
      </div>
      {summary.unconverted.length > 0 && (
        <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
          {t.unconvertedNote.value.replace(
            '{{list}}',
            summary.unconverted.map(entry => entry.currency).join(', '),
          )}{' '}
          <SetRateLink gaps={summary.missing} />
        </span>
      )}
    </div>
  );
}

export default function AccountsPage() {
  const t = useIntlayer('accountsPage');
  const { groups } = useAccountLabels();
  const { accounts, summary, unlinked, isPending, isFetching, error } = useAccounts();
  const mutations = useAccountMutations(t.failed.value);

  const [formOpen, setFormOpen] = useState(false);
  const [initialForm, setInitialForm] = useState<AccountForm>(() => emptyAccountForm(''));
  const [linkOpen, setLinkOpen] = useState(false);
  const [showArchived, setShowArchived] = useState(false);

  const workspaceCurrency = summary?.currency ?? '';
  const openCreate = () => {
    setInitialForm(emptyAccountForm(workspaceCurrency));
    setFormOpen(true);
  };
  useQuickActions([{ id: 'new-account', label: t.addAccount.value, icon: Plus, run: openCreate }]);

  const openFromFound = (found: FoundAccount) => {
    const masked = maskedAccountNumber(found.accountNumber) ?? found.accountNumber;
    const opening = openingBalanceOf(found.statements);
    setInitialForm({
      ...emptyAccountForm(found.currency),
      name: found.bank
        ? `${found.bank} ${masked}`
        : t.accountWithNumber.value.replace('{{number}}', masked),
      bankName: found.bank ?? '',
      accountNumber: found.accountNumber,
      openingBalance: opening === null ? '' : String(opening),
      statementIds: found.statements.map(statement => statement.id),
    });
    setFormOpen(true);
  };

  const save = async (form: AccountForm) => {
    if (await mutations.create(form)) {
      setFormOpen(false);
    }
  };

  const link = async (byAccount: Map<string, string[]>) => {
    for (const [accountId, statementIds] of byAccount) {
      if (!(await mutations.attach(accountId, statementIds))) {
        return;
      }
    }
    setLinkOpen(false);
  };

  const active = accounts.filter(account => account.isActive);
  const archived = accounts.filter(account => !account.isActive);
  const byGroup = new Map<AccountGroup, Account[]>();
  for (const account of active) {
    const group = accountGroupOf(account.type);
    byGroup.set(group, [...(byGroup.get(group) ?? []), account]);
  }
  const found = findAccounts(unlinked);
  // Statements of a found account are offered there (create it); sorting is for
  // the rest: those an existing account would take, and those with no number.
  const inFound = new Set(found.flatMap(account => account.statements.map(item => item.id)));
  const toSort = unlinked.filter(statement => !inFound.has(statement.id));
  const noAccounts = !(isPending || error) && accounts.length === 0;

  return (
    <Box
      component="main"
      sx={{
        px: { xs: 2, md: 4 },
        pt: 'var(--seneca-page-top, 24px)',
        pb: 3,
        width: '100%',
        display: 'grid',
        gap: 3,
        alignContent: 'start',
      }}
    >
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 2 }}>
        <PageTitle path="/accounts" />
        {noAccounts ? null : (
          <ReadOnlyHint>
            <Button variant="contained" className="seneca-bottom-bar-source" onClick={openCreate}>
              <Plus size={18} aria-hidden />
              {t.addAccount}
            </Button>
          </ReadOnlyHint>
        )}
      </Box>

      {summary && active.length > 0 && (
        <Summary
          summary={summary}
          mayBeOverpaid={active.some(
            account =>
              isDebtType(account.type) && (account.balance === null || account.balance > 0),
          )}
        />
      )}

      {isPending && <AccountsSkeleton />}

      <FoundStatements
        found={found}
        unlinkedCount={accounts.length > 0 ? toSort.length : 0}
        onCreate={openFromFound}
        onSort={() => setLinkOpen(true)}
      />

      {error && !isPending && <LoadError spacing={6}>{t.loadError}</LoadError>}

      {noAccounts && (
        <EmptyState
          // Alone on the page it sits in the middle; under the found accounts it follows them.
          fill={found.length === 0}
          icon={<CoinsLineIcon />}
          title={t.emptyTitle}
          description={t.emptyHint}
          action={
            <ReadOnlyHint>
              <Button variant="contained" onClick={openCreate}>
                {t.addAccount}
              </Button>
            </ReadOnlyHint>
          }
        />
      )}

      <div
        style={{
          display: 'grid',
          gap: 24,
          opacity: isFetching && !isPending ? 0.6 : 1,
          transition: 'opacity 150ms ease',
        }}
      >
        {ACCOUNT_GROUPS.filter(group => byGroup.has(group)).map(group => (
          <section key={group} style={{ display: 'grid', gap: 8 }} aria-label={groups[group]}>
            <span style={{ fontSize: 13, color: 'var(--text-muted)', paddingLeft: 4 }}>
              {groups[group]}
            </span>
            <div style={cardStyle}>
              {byGroup.get(group)?.map(account => (
                <AccountRow key={account.id} account={account} />
              ))}
            </div>
          </section>
        ))}

        {archived.length > 0 && (
          <section style={{ display: 'grid', gap: 8 }}>
            <Button
              variant="text"
              onClick={() => setShowArchived(value => !value)}
              aria-expanded={showArchived}
              sx={{ justifySelf: 'start', color: 'var(--text-muted)' }}
            >
              {t.archivedSection.value.replace('{{count}}', String(archived.length))}
            </Button>
            {showArchived && (
              <div style={cardStyle}>
                {archived.map(account => (
                  <AccountRow key={account.id} account={account} />
                ))}
              </div>
            )}
          </section>
        )}
      </div>

      <AccountFormDrawer
        open={formOpen}
        editing={false}
        initial={initialForm}
        saving={mutations.saving}
        onClose={() => setFormOpen(false)}
        onSave={form => void save(form)}
      />

      <LinkStatementsDrawer
        open={linkOpen}
        statements={toSort}
        accounts={accounts}
        saving={mutations.saving}
        onClose={() => setLinkOpen(false)}
        onLink={byAccount => void link(byAccount)}
      />
    </Box>
  );
}
