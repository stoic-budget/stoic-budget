'use client';

import NextLink from 'next/link';
import { fillTemplateNodes } from '@/app/components/ui/private-amount';
import { useIntlayer, useLocale } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import type { Account } from '../hooks/useAccounts';

/**
 * What an account's balance leaves out: the rows still in Review, with what they
 * add up to. Said where the number is, so a balance that lags the bank has a reason.
 */
export function PendingReviewLine({
  account,
  showLink = false,
  style,
}: {
  account: Account;
  /** A way into Review; left off inside a row that is itself a link. */
  showLink?: boolean;
  style: React.CSSProperties;
}): React.JSX.Element | null {
  const t = useIntlayer('accountsPage');
  const tCheck = useIntlayer('accountBalanceCheck');
  const { locale } = useLocale();
  if (account.pendingReviewCount <= 0) {
    return null;
  }
  const count = String(account.pendingReviewCount);
  const amount = account.pendingReviewAmount;
  return (
    <span style={style}>
      {amount === null
        ? t.pendingReview.value.replace('{{count}}', count)
        : fillTemplateNodes(t.pendingReviewSum.value.replace('{{count}}', count), {
            amount: `${amount > 0 ? '+' : ''}${formatMoney(amount, account.currency, locale)}`,
          })}
      {showLink && (
        <>
          {' · '}
          <NextLink href="/review" style={{ color: 'inherit', textDecoration: 'underline' }}>
            {tCheck.openReview}
          </NextLink>
        </>
      )}
    </span>
  );
}
