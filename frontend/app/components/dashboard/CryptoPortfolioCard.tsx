'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import type React from 'react';
import {
  flowsWaitingHint,
  waitingOnEitherSide,
} from '@/app/(main)/crypto/components/flows-waiting';
import { TokenIcon } from '@/app/(main)/crypto/components/TokenIcon';
import { MissingRatesBanner } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import { ChevronRight } from '@/app/components/icons';
import { PRIVATE_CLASS, PrivateAmount } from '@/app/components/ui/private-amount';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { useIntlayer, useLocale } from '@/app/i18n';
import type { CryptoSummary } from '@/app/lib/contracts';
import { apiQueryDecoded } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';
import { useIsWideSection } from './section-span';

/** Holdings the card lists with the row to itself; the rest are on the crypto page. */
const WIDE_HOLDINGS = 8;
/** Holdings listed under the value when the card shares its row. */
const HALF_HOLDINGS = 5;

/**
 * The card is on the Overview for everyone, so it draws itself only for a
 * linked wallet that holds something (priced or not) or moved something in the
 * month shown.
 */
function hasSomethingToShow(summary: CryptoSummary): boolean {
  return (
    summary.walletCount > 0 &&
    (summary.holdings.length > 0 ||
      summary.unpriced.length > 0 ||
      summary.portfolioValue !== 0 ||
      summary.income !== 0 ||
      summary.expense !== 0)
  );
}

type CryptoPortfolioCardProps = {
  formatAmount: (value: number) => string;
  /** The dashboard's month as `YYYY-MM`; the in/out line follows it. */
  month: string;
  monthLabel: string;
};

/**
 * What the wallets are worth right now, plus how much crypto came in and went out
 * in the month the dashboard is showing — so months can be compared. The value is
 * always today's (past balances are not reconstructed); the flows are booked at
 * the rate on the transfer date. Shown only once a wallet exists.
 */
export function CryptoPortfolioCard({
  formatAmount,
  month,
  monthLabel,
}: CryptoPortfolioCardProps): React.JSX.Element | null {
  const workspaceId = useWorkspaceId();
  const t = useIntlayer('cryptoPage');
  const picker = useIntlayer('cryptoCoinPicker');
  const { locale } = useLocale();
  const wide = useIsWideSection();
  // Cached, so the card is drawn at once when Overview is opened again. The
  // dashboard must render without crypto: a failed request just leaves it hidden.
  const { data: summary } = useQuery({
    queryKey: queryKeys.cryptoMonthSummary(workspaceId, month),
    queryFn: ({ signal }) =>
      apiQueryDecoded({
        url: '/crypto/summary',
        params: { month },
        signal,
        contract: 'CryptoSummary',
      }),
    enabled: Boolean(workspaceId),
    // Another month keeps the card in place until its figures arrive.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === workspaceId ? previous : undefined,
  });

  if (!(summary && hasSomethingToShow(summary))) {
    return null;
  }

  const change = summary.portfolioChangeSinceYesterday;
  // A "—" above says why: which coin's rows wait, and for what.
  const waiting = flowsWaitingHint(waitingOnEitherSide(summary.flowsWaiting), {
    waitsForCoin: picker.waitsForCoin.value,
    waitsForPrice: picker.waitsForPrice.value,
  });
  const coins = new Intl.NumberFormat(locale, { maximumFractionDigits: 6 });
  const percent = (value: number) => `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(1)}%`;

  const holdings = summary.holdings.slice(0, wide ? WIDE_HOLDINGS : HALF_HOLDINGS);

  const overview = (
    <div>
      <div className="seneca-dashboard__card-sub">{t.portfolio}</div>
      <div className={`seneca-dashboard__stat-value ${PRIVATE_CLASS}`} style={VALUE_STYLE}>
        {summary.portfolioValue === null ? '—' : formatAmount(summary.portfolioValue)}
      </div>
      {change !== null && (
        <div className="seneca-dashboard__card-sub">
          <span
            className={
              change >= 0
                ? 'seneca-dashboard__amount--positive'
                : 'seneca-dashboard__amount--negative'
            }
          >
            {percent(change)}
          </span>{' '}
          {t.sinceYesterday}
        </div>
      )}
      <div className="seneca-dashboard__card-sub">
        {monthLabel} ·{' '}
        <PrivateAmount className="seneca-dashboard__amount--positive">
          {summary.income === null ? '—' : `+${formatAmount(summary.income)}`}
        </PrivateAmount>{' '}
        ·{' '}
        <PrivateAmount className="seneca-dashboard__amount--negative">
          {summary.expense === null ? '—' : `−${formatAmount(summary.expense)}`}
        </PrivateAmount>
      </div>
      {waiting && <div className="seneca-dashboard__card-sub">{waiting}</div>}
      {/* No USD rate: the figures above are USD at face value (#787). */}
      {summary.missingRates?.length ? (
        <div className="seneca-dashboard__card-sub">
          <MissingRatesBanner notCounted={[...summary.missingRates]} missing={summary.missing} />
        </div>
      ) : null}
    </div>
  );

  // What is held, and how each coin is doing.
  const table = holdings.length > 0 && (
    <table
      className={
        wide
          ? 'seneca-dashboard__holdings'
          : 'seneca-dashboard__holdings seneca-dashboard__holdings--stacked'
      }
    >
      <thead>
        <tr>
          <th>{t.asset}</th>
          <th>{t.amount}</th>
          <th>{t.worth}</th>
          <th>{t.unrealized}</th>
        </tr>
      </thead>
      <tbody>
        {holdings.map(holding => (
          <tr key={holding.asset}>
            <td>
              <span className="seneca-dashboard__holdings-asset">
                <TokenIcon asset={holding.asset} coinId={holding.coinId} size={22} />
                {holding.asset}
              </span>
            </td>
            <td>{coins.format(Number(holding.amount))}</td>
            <td className={PRIVATE_CLASS}>
              {holding.value === null ? '—' : formatAmount(holding.value)}
            </td>
            <td
              className={
                holding.unrealizedPercent === null
                  ? undefined
                  : holding.unrealizedPercent >= 0
                    ? 'seneca-dashboard__amount--positive'
                    : 'seneca-dashboard__amount--negative'
              }
            >
              {holding.unrealizedPercent === null ? '—' : percent(holding.unrealizedPercent)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  // With the row to itself the table sits beside the value; sharing a row it
  // goes underneath, so the card fills the height its neighbour gives it.
  if (!wide) {
    return (
      <Link href="/crypto" className="seneca-dashboard__card" style={STACKED_CARD_STYLE}>
        <div style={HEAD_STYLE}>
          {overview}
          <ChevronRight size={20} style={CHEVRON_STYLE} />
        </div>
        {table}
      </Link>
    );
  }

  return (
    <Link href="/crypto" className="seneca-dashboard__card" style={CARD_STYLE}>
      {overview}
      {table}
      <ChevronRight size={20} style={CHEVRON_STYLE} />
    </Link>
  );
}

// The card class lays its children out in a column; this one reads as a row, with
// the value against the left edge and the chevron against the right.
const CARD_STYLE = {
  display: 'flex',
  flexDirection: 'row',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 16,
  textDecoration: 'none',
} as const;

const STACKED_CARD_STYLE = { gap: 16, textDecoration: 'none' } as const;

const HEAD_STYLE = {
  display: 'flex',
  alignItems: 'flex-start',
  justifyContent: 'space-between',
  gap: 16,
} as const;

// The card is a link, whose own colour is not the app's: the arrow takes the brand green.
const CHEVRON_STYLE = { color: 'var(--primary)', flexShrink: 0 } as const;

const VALUE_STYLE = { fontSize: 22 } as const;
