'use client';

import Skeleton from '@mui/material/Skeleton';
import React from 'react';
import { MissingRatesBanner } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import { Card } from '@/app/components/ui/card';
import { fillTemplateNodes, PRIVATE_CLASS } from '@/app/components/ui/private-amount';
import { useIntlayer } from '@/app/i18n';
import { FALLBACK_CURRENCY } from '@/app/lib/currency';
import { formatMoney } from '@/app/lib/format-money';
import type { PayableDirection, PayablesSummary } from '@/app/lib/payables-api';
import { type PluralForms, plural } from '@/app/lib/plural';
import { getSummaryCardItems } from './payables-utils';

/** An overview shows whole units; cents only where they are a real part of the figure. */
const CENTS_BELOW = 100;

interface PayableSummaryCardsProps {
  /** Null while it loads: the cards keep their labels, the figures wait. */
  summary: PayablesSummary | null;
  locale?: string;
  currency?: string;
  /** Receivables name the part of Received owed back to clients. */
  direction?: PayableDirection;
  labels: {
    toPay: string;
    overdue: string;
    dueThisWeek: string;
    paidTotal: string;
    /** "{{count}} items" in the language's plural forms. */
    itemsCount: PluralForms;
    /** "In {currency}, converted from {currencies}": under the cards when bills were converted. */
    convertedNote: string;
  };
}

const EMPTY = '—';
const CARD_KEYS = ['toPay', 'overdue', 'dueThisWeek', 'paidTotal'];

function PayableSummaryCards({
  summary,
  locale = 'en',
  currency = FALLBACK_CURRENCY,
  direction,
  labels,
}: PayableSummaryCardsProps): React.JSX.Element {
  const loading = summary === null;
  const cards = summary
    ? getSummaryCardItems(summary)
    : CARD_KEYS.map(key => ({ key, value: 0, count: 0 }));
  const items = cards.map(item => ({
    ...item,
    label: labels[item.key as 'toPay' | 'overdue' | 'dueThisWeek' | 'paidTotal'],
  }));
  const converted = summary?.convertedCurrencies ?? [];
  const unbookedText = useIntlayer('payablesUnbooked');
  // Received on paper, not yet in an account: it counts as income once its bank row arrives.
  const unbooked = summary?.unbookedTotal ?? 0;
  const amountsText = useIntlayer('payableAmounts');
  // Paid past what credited or edited invoices now ask: owed back until a refund can be recorded.
  const owedBack = direction === 'receivable' ? (summary?.overpaidTotal ?? 0) : 0;
  const money = (value: number) =>
    formatMoney(value, currency, locale, {
      fractionDigits: Math.abs(value) < CENTS_BELOW ? 2 : 0,
    });

  return (
    <div className="seneca-payable-summary-wrap">
      <div className="seneca-payable-summary">
        {items.map(item => (
          <Card
            key={item.key}
            className="seneca-payable-summary__card"
            style={{ border: '1px solid var(--border-color)', boxShadow: 'none' }}
          >
            {/* One shape for every card: label, figure, count — so the row does not jump. */}
            <div className="seneca-payable-summary__card-content">
              <div className="seneca-payable-summary__label">{item.label}</div>
              <div className={`seneca-payable-summary__value ${PRIVATE_CLASS}`}>
                {loading ? (
                  <Skeleton variant="text" width={120} />
                ) : item.value === null ? (
                  // No rate for a currency in it: a dash, not a face-value sum.
                  EMPTY
                ) : item.value === 0 ? (
                  EMPTY
                ) : (
                  money(item.value)
                )}
              </div>
              <div className="seneca-payable-summary__count">
                {loading ? (
                  <Skeleton variant="text" width={56} />
                ) : (
                  plural(locale, item.count, labels.itemsCount)
                )}
                {/* Beside a dash (no rate) a part of it would be a figure nobody added up. */}
                {item.key === 'paidTotal' && item.value !== null && unbooked > 0 && (
                  <span className="seneca-payable-summary__unbooked">
                    {' · '}
                    {fillTemplateNodes(unbookedText.notInAccountTotal.value, {
                      amount: money(unbooked),
                    })}
                  </span>
                )}
              </div>
              {item.key === 'paidTotal' && item.value !== null && owedBack > 0 && (
                <div className="seneca-payable-summary__count seneca-payable-summary__owed-back">
                  {fillTemplateNodes(amountsText.owedBackTotal.value, { amount: money(owedBack) })}
                </div>
              )}
            </div>
          </Card>
        ))}
      </div>
      {converted.length > 0 && (
        <p className="seneca-payable-summary__note">
          {labels.convertedNote
            .replace('{currency}', currency)
            .replace('{currencies}', converted.join(', '))}
        </p>
      )}
      {/* Bills in a currency with no rate are left out of the figures: say which (#787). */}
      <MissingRatesBanner
        notCounted={[...(summary?.missingRates ?? [])]}
        missing={summary?.missing}
      />
    </div>
  );
}

export default PayableSummaryCards;
