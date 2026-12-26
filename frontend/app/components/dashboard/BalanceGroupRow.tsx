'use client';

import clsx from 'clsx';
import Link from 'next/link';
import type React from 'react';
import { useId, useState } from 'react';
import { countsInNetWorth, isDebtType } from '@/app/(main)/accounts/account-types';
import { ChevronRight } from '@/app/components/icons';
import { PrivateAmount } from '@/app/components/ui/private-amount';
import { useIntlayer } from '@/app/i18n';
import type { NetWorthGroup, WalletItem } from '@/app/lib/contracts';
import { Sparkline } from './ui';
import { useGroupAccounts } from './use-group-accounts';

/** Sheet lines computed from the accounts: opened, they list the accounts themselves. */
const CASH_LINE = 'ASSET_CASH';
const DEBTS_LINE = 'LIABILITY_ACCOUNT_DEBTS';

interface BalanceGroupRowProps {
  group: NetWorthGroup;
  name: React.ReactNode;
  /** The total is today's, not a past month's: the money outside accounts is known for today only. */
  isPresent: boolean;
  /** Whole units in the workspace currency. */
  formatWhole: (value: number) => React.ReactNode;
  /** Exact amount in a given currency, for an account held in its own. */
  formatIn: (value: number, currency: string) => string;
}

/** How much the group moved over the window; null when either end has no exchange rate. */
function changeOf(group: NetWorthGroup): number | null {
  const first = group.series.length > 0 ? group.series[0] : group.amount;
  return group.amount === null || first === null ? null : group.amount - first;
}

/** Up is good for what is owned and bad for what is owed; no change says nothing. */
function tone(group: NetWorthGroup): 'up' | 'down' | 'flat' {
  const change = changeOf(group);
  if (!change) {
    return 'flat';
  }
  return change > 0 === (group.side === 'asset') ? 'up' : 'down';
}

/** Signed like the amount shown in its place ("−€250"); what rounds to nothing has no sign. */
function percentText(value: number | null): string {
  const shown = Math.abs(value ?? 0).toFixed(1);
  if (Number(shown) === 0) {
    return `${shown}%`;
  }
  return `${(value ?? 0) > 0 ? '+' : '−'}${shown}%`;
}

/** One group of the balances card: total and trend, opening onto what it holds. */
export function BalanceGroupRow({
  group,
  name,
  isPresent,
  formatWhole,
  formatIn,
}: BalanceGroupRowProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const linesId = useId();
  const t = useIntlayer('balancesCard');
  const holds = (code: string): boolean => group.lines.some(line => line.code === code);
  const { wallets, summary } = useGroupAccounts({
    accounts: open && (holds(CASH_LINE) || holds(DEBTS_LINE)),
    outside: open && isPresent && holds(CASH_LINE),
  });

  const accountsFor = (code: string): WalletItem[] =>
    (wallets ?? []).filter(
      wallet =>
        wallet.isActive &&
        // The group's total leaves these out; listing them would not add up to it.
        countsInNetWorth(wallet) &&
        wallet.balance !== 0 &&
        // A card or loan paid past zero owes nothing: its money is cash, as the totals count it.
        // One with no balance (a row without a rate) is in both, as "—", like both totals.
        (code === DEBTS_LINE
          ? wallet.type === (group.key === 'credit_cards' ? 'credit_card' : 'loan') &&
            !((wallet.balance ?? 0) > 0)
          : !isDebtType(wallet.type) || wallet.balance === null || wallet.balance > 0),
    );
  const change = changeOf(group);
  const rowTone = tone(group);
  const figure = (value: number | null): React.ReactNode =>
    value === null ? '—' : formatWhole(value);
  // A line drawn across a day with no rate would be a figure nobody added up.
  const points = group.series.filter((value): value is number => value !== null);

  return (
    <li className="seneca-dashboard__balance">
      <button
        type="button"
        className="seneca-dashboard__balance-head"
        aria-expanded={open}
        aria-controls={linesId}
        onClick={() => setOpen(value => !value)}
      >
        <ChevronRight
          size={16}
          className={clsx(
            'seneca-dashboard__balance-chevron',
            open && 'seneca-dashboard__balance-chevron--open',
          )}
          aria-hidden
        />
        <span className="seneca-dashboard__balance-name">{name}</span>
        <span
          className={clsx(
            'seneca-dashboard__balance-spark',
            `seneca-dashboard__balance-trend--${rowTone}`,
          )}
        >
          {points.length === group.series.length && <Sparkline points={points} h={28} w={160} />}
        </span>
        <span className="seneca-dashboard__balance-figures">
          <span className="seneca-dashboard__balance-amount">{figure(group.amount)}</span>
          {change !== null && change !== 0 && (
            <span
              className={clsx(
                'seneca-dashboard__balance-trend',
                `seneca-dashboard__balance-trend--${rowTone}`,
              )}
            >
              {/* From zero a percentage means nothing; the amount that came says it. */}
              {group.changePercent === null ? (
                <>
                  {change > 0 ? '+' : '−'}
                  {formatWhole(Math.abs(change))}
                </>
              ) : (
                <PrivateAmount>{percentText(group.changePercent)}</PrivateAmount>
              )}
            </span>
          )}
        </span>
      </button>
      {open && (
        <ul id={linesId} className="seneca-dashboard__balance-lines">
          {group.lines.flatMap(line => {
            const accounts =
              line.code === CASH_LINE || line.code === DEBTS_LINE ? accountsFor(line.code) : [];
            if (accounts.length === 0) {
              return [
                <li key={line.id}>
                  <Link href="/net-worth" className="seneca-dashboard__balance-line">
                    <span>{line.name}</span>
                    <span>{figure(line.amount)}</span>
                  </Link>
                </li>,
              ];
            }
            // A debt is shown as owed, like its group; an overdrawn account keeps its minus.
            const sign = line.code === DEBTS_LINE ? -1 : 1;
            const rows = accounts.map(account => (
              <li key={account.id}>
                <Link href={`/accounts/${account.id}`} className="seneca-dashboard__balance-line">
                  <span>{account.name}</span>
                  <PrivateAmount>
                    {account.balance === null
                      ? '—'
                      : formatIn(sign * account.balance, account.currency)}
                  </PrivateAmount>
                </Link>
              </li>
            ));
            // The group's total has the money no account holds too: without it the rows fall short.
            if (line.code === CASH_LINE && isPresent && summary && summary.outsideAccounts !== 0) {
              rows.push(
                <li key="outside">
                  <Link href="/accounts" className="seneca-dashboard__balance-line">
                    <span>{t.outsideAccounts}</span>
                    <span>{figure(summary.outsideAccounts)}</span>
                  </Link>
                </li>,
              );
            }
            return rows;
          })}
        </ul>
      )}
    </li>
  );
}
