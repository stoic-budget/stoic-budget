'use client';

import Link from 'next/link';
import type React from 'react';
import { ratesHref } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import { useIntlayer, useLocale } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import { formatStoredDate } from '@/app/lib/user-format-store';
import { PRIVATE_CLASS } from '../ui/private-amount';
import { useTransactionHomeValue } from './hooks/useTransactionHomeValue';

/**
 * Under a foreign-currency row's amount: what it is worth in the workspace currency and the rate
 * of its day, the one every total uses ("= C$3,281.04 at 1.3671 (3 Dec)"). Without a rate for that
 * day it says so and leads to where one is set. Nothing for a row in the workspace currency.
 */
export function HomeValueLine({
  transactionId,
}: {
  transactionId: string;
}): React.JSX.Element | null {
  const t = useIntlayer('homeValue');
  const { locale } = useLocale();
  const home = useTransactionHomeValue(transactionId);
  if (!home) return null;
  const day = formatStoredDate(home.day);
  if (home.amount === null || home.rate === null) {
    return (
      <Link
        className="seneca-tx-summary__home"
        href={ratesHref(home.day, [{ currency: home.from, to: home.currency }])}
      >
        {t.noRate.value.replace('{{day}}', day)}
      </Link>
    );
  }
  // Significant digits, so a tiny rate is not shown as a flat 0.
  const rate = home.rate.toLocaleString(locale, { maximumSignificantDigits: 6 });
  return (
    <div className={`seneca-tx-summary__home ${PRIVATE_CLASS}`}>
      {`= ${formatMoney(home.amount, home.currency, locale)} ${t.at.value} ${rate} (${day})`}
    </div>
  );
}
