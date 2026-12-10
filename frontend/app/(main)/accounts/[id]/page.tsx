'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { SetRateLink } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import { LazyNetWorthArea } from '@/app/components/charts/lazy-charts';
import { Breadcrumbs } from '@/app/components/ui/breadcrumbs';
import { LoadError } from '@/app/components/ui/load-error';
import { ModalFooter, ModalShell } from '@/app/components/ui/modal-shell';
import { ReadOnlyHint } from '@/app/components/versions/ReadOnlyHint';
import { useIntlayer, useLocale } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import { accountSubtitle, countsInNetWorth, isDebtType } from '../account-types';
import { AccountCoverageCard } from '../components/AccountCoverageCard';
import { AccountCreditLimit } from '../components/AccountCreditLimit';
import { AccountDetailSkeleton } from '../components/AccountDetailSkeleton';
import { AccountFormDrawer } from '../components/AccountFormDrawer';
import {
  AccountBalanceCheckNote,
  AccountReconciliation,
} from '../components/AccountReconciliation';
import { AccountBadge, AccountBalance } from '../components/AccountRow';
import { AccountStatementsCard } from '../components/AccountStatementsCard';
import { AccountTransactionsCard } from '../components/AccountTransactionsCard';
import { cardStyle, mutedStyle, titleStyle } from '../components/account-detail-styles';
import { BalanceCheckDialog } from '../components/BalanceCheckDialog';
import { LoanSection } from '../components/loan/LoanSection';
import { useAccountLabels } from '../components/use-account-labels';
import {
  type AccountForm,
  accountToForm,
  useAccount,
  useAccountMutations,
} from '../hooks/useAccounts';

export default function AccountPage(): React.JSX.Element {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? '';
  const router = useRouter();
  const t = useIntlayer('accountsPage');
  const tCheck = useIntlayer('accountBalanceCheck');
  const { types } = useAccountLabels();
  const { locale } = useLocale();
  const { account, series, statements, transactions, isPending, error } = useAccount(id);
  const mutations = useAccountMutations(t.failed.value);

  const [formOpen, setFormOpen] = useState(false);
  const [initialForm, setInitialForm] = useState<AccountForm | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [checking, setChecking] = useState(false);

  const openEdit = () => {
    if (account) {
      setInitialForm(accountToForm(account));
      setFormOpen(true);
    }
  };
  const save = async (form: AccountForm) => {
    if (await mutations.update(id, form)) {
      setFormOpen(false);
    }
  };
  const money = (value: number) => formatMoney(value, account?.currency ?? 'EUR', locale);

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
      <Breadcrumbs parent="/accounts" current={account?.name} />

      {error && !isPending && <LoadError spacing={6}>{t.notFound}</LoadError>}

      {isPending && <AccountDetailSkeleton />}

      {account && (
        <>
          <header style={{ display: 'flex', alignItems: 'flex-start', gap: 16 }}>
            <AccountBadge type={account.type} size={44} />
            <div style={{ display: 'grid', gap: 4, flex: 1, minWidth: 0 }}>
              <h1 style={{ margin: 0, fontSize: 20, fontWeight: 500, color: 'var(--foreground)' }}>
                {account.name}
              </h1>
              <span style={mutedStyle}>
                {[
                  types[account.type],
                  accountSubtitle(account),
                  account.currency,
                  !countsInNetWorth(account) && t.notInNetWorth.value,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </div>
            <ReadOnlyHint>
              <Button variant="outlined" onClick={openEdit}>
                {t.edit}
              </Button>
            </ReadOnlyHint>
          </header>

          <div style={{ display: 'grid', gap: 6 }}>
            <AccountBalance account={account} size={32} />
            <AccountCreditLimit account={account} barWidth={360} />
            <AccountReconciliation account={account} />
            <AccountBalanceCheckNote account={account} />
            <ReadOnlyHint>
              <Button
                variant="text"
                sx={{ justifySelf: 'start', px: 0, minWidth: 0 }}
                onClick={() => setChecking(true)}
              >
                {tCheck.action}
              </Button>
            </ReadOnlyHint>
            {account.unconvertedCurrencies.length > 0 && (
              <span style={mutedStyle}>
                {t.unconvertedNote.value.replace(
                  '{{list}}',
                  account.unconvertedCurrencies.join(', '),
                )}{' '}
                <SetRateLink gaps={account.missing} />
              </span>
            )}
            {!account.isActive && (
              <ReadOnlyHint>
                <Button
                  variant="text"
                  sx={{ justifySelf: 'start' }}
                  onClick={() => void mutations.setActive(account.id, true)}
                >
                  {t.restore}
                </Button>
              </ReadOnlyHint>
            )}
          </div>

          <AccountCoverageCard account={account} money={money} />

          {series.length > 1 && (
            <section style={cardStyle}>
              <h2 style={titleStyle}>{t.balanceTitle}</h2>
              <div className="seneca-chart__box">
                <LazyNetWorthArea
                  points={series.map(point => ({ date: point.date, value: point.balance }))}
                  positive={series[series.length - 1].balance >= series[0].balance}
                  locale={locale}
                  formatValue={money}
                />
              </div>
            </section>
          )}

          {isDebtType(account.type) && (
            <LoanSection account={account} money={money} locale={locale} />
          )}

          <AccountStatementsCard
            account={account}
            statements={statements}
            mutations={mutations}
            money={money}
          />

          <AccountTransactionsCard transactions={transactions} money={money} />

          {initialForm && (
            <AccountFormDrawer
              open={formOpen}
              editing
              initial={initialForm}
              saving={mutations.saving}
              onClose={() => setFormOpen(false)}
              onSave={form => void save(form)}
              onArchive={() =>
                void mutations.setActive(account.id, false).then(ok => ok && setFormOpen(false))
              }
              onDelete={() => {
                setFormOpen(false);
                setDeleting(true);
              }}
            />
          )}

          <BalanceCheckDialog
            account={account}
            open={checking}
            onClose={() => setChecking(false)}
          />

          <ModalShell
            isOpen={deleting}
            onClose={() => setDeleting(false)}
            title={t.deleteTitle}
            size="sm"
            footer={
              <ModalFooter
                onCancel={() => setDeleting(false)}
                onConfirm={() =>
                  void mutations.remove(account.id).then(ok => ok && router.push('/accounts'))
                }
                cancelText={t.cancel.value}
                confirmText={t.delete.value}
                confirmVariant="destructive"
                isConfirmLoading={mutations.saving}
              />
            }
          >
            <p style={{ margin: 0, fontSize: 14, color: 'var(--text-muted)' }}>
              {t.deleteBody.value.replace('{{count}}', String(account.transactionCount))}
            </p>
          </ModalShell>
        </>
      )}
    </Box>
  );
}
