'use client';

import Button from '@mui/material/Button';
import { SetRateLink } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import { ReadOnlyHint } from '@/app/components/versions/ReadOnlyHint';
import { useIntlayer } from '@/app/i18n';
import type { LoanSchedule, LoanTermsItem } from '@/app/lib/contracts';
import {
  cardStyle,
  figureStyle,
  formatDay,
  mutedStyle,
  titleStyle,
} from '../account-detail-styles';

const statGrid = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
  gap: 16,
} as const;

function Stat({ label, value }: { label: React.ReactNode; value: string }): React.JSX.Element {
  return (
    <div style={{ display: 'grid', gap: 2 }}>
      <span style={mutedStyle}>{label}</span>
      <span style={figureStyle}>{value}</span>
    </div>
  );
}

/** The terms in figures, and where the account stands today against them. */
export function LoanTermsCard({
  terms,
  schedule,
  money,
  locale,
  onEdit,
}: {
  terms: LoanTermsItem;
  schedule: LoanSchedule | null;
  money: (value: number) => string;
  locale: string;
  onEdit: () => void;
}): React.JSX.Element {
  const t = useIntlayer('loanSchedule');
  const methods = {
    annuity: t.methodAnnuity.value,
    linear: t.methodLinear.value,
    interest_only: t.methodInterestOnly.value,
  };
  const plan = schedule?.plan;
  const nextRow = plan?.rows.find(row => row.date > (schedule?.today ?? ''));
  const rate = nextRow?.annualRate ?? Number(terms.annualRate);
  const actual = schedule?.actual;
  const projection = schedule?.projection ?? null;
  // The payment due next, as the terms ask it (and the reminder bills take it): after a
  // rate change it is no longer the first one, and the first payment of a broken first
  // period carries its odd days, so the regular one is quoted until it is paid.
  const planned = nextRow && nextRow.period > 1 ? nextRow.payment : plan?.regularPayment;
  // Ahead of plan with extra payments that lower the payment, the real balance asks less
  // (as the payoff date and interest beside it assume). Behind plan the projection would
  // raise it to catch up; the terms' payment is still what is due, so it stays.
  const payment =
    planned !== undefined && projection ? Math.min(planned, projection.regularPayment) : planned;
  // When it ends and the interest left are worked out from the real balance (extra
  // payments in it); the plan stands for them only while there is no real balance.
  // Paid off, nothing is left to show.
  const left = projection
    ? {
        payoffDate: projection.payoffDate,
        interest: projection.totalInterest,
        interestLabel: t.interestLeft,
      }
    : plan && !actual
      ? {
          payoffDate: plan.payoffDate,
          interest: plan.totalInterest,
          interestLabel: t.totalInterest,
        }
      : null;
  // Still owed with nothing projected: past the last payment date, or past what a loan can be.
  const noPayoff =
    actual && !projection && actual.balance >= 0.005
      ? nextRow
        ? t.tooLargeToPlan.value
        : t.noDateLeft.value.replace('{{amount}}', money(actual.balance))
      : null;
  const unconverted = schedule?.unconvertedCurrencies ?? [];
  const percent = new Intl.NumberFormat(locale, { maximumFractionDigits: 4 });

  let standing: string | null = null;
  const isAhead = !!actual && actual.difference <= -0.005;
  if (actual) {
    const gap = Math.abs(actual.difference);
    standing =
      gap < 0.005
        ? t.onPlan.value
        : (actual.difference < 0 ? t.ahead.value : t.behind.value).replace(
            '{{amount}}',
            money(gap),
          );
  }

  return (
    <section style={cardStyle}>
      <div
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}
      >
        <h2 style={titleStyle}>{t.sectionTitle}</h2>
        <ReadOnlyHint>
          <Button variant="text" onClick={onEdit}>
            {t.edit}
          </Button>
        </ReadOnlyHint>
      </div>
      <span style={mutedStyle}>
        {[
          money(Number(terms.principal)),
          `${percent.format(rate)} %`,
          `${t.termMonths.value}: ${terms.termMonths}`,
          methods[terms.method],
          terms.dayCount,
        ].join(' · ')}
      </span>
      <div style={statGrid}>
        {left && payment !== undefined && <Stat label={t.regularPayment} value={money(payment)} />}
        {left?.payoffDate && (
          <Stat label={t.payoffDate} value={formatDay(left.payoffDate, locale)} />
        )}
        {left && <Stat label={left.interestLabel} value={money(left.interest)} />}
        {actual && <Stat label={t.owedToday} value={money(actual.balance)} />}
      </div>
      {noPayoff && <span style={mutedStyle}>{noPayoff}</span>}
      {actual && plan?.payoffDate && (
        // The figures above follow the real balance: the plan's own stay in view, named as such.
        <span style={mutedStyle}>
          {t.originalPlan.value
            .replace('{{date}}', formatDay(plan.payoffDate, locale))
            .replace('{{amount}}', money(plan.totalInterest))}
        </span>
      )}
      {standing && (
        <div style={{ display: 'grid', gap: 2 }}>
          <span style={mutedStyle}>{standing}</span>
          {/* A payment counts whole as repaid debt: the interest inside it is not split off
              yet, which makes the loan look ahead; it says nothing of being behind. */}
          {isAhead && <span style={mutedStyle}>{t.standingHint}</span>}
        </div>
      )}
      {unconverted.length > 0 && (
        <span style={mutedStyle}>
          {t.unconvertedNote.value.replace('{{list}}', unconverted.join(', '))}{' '}
          <SetRateLink gaps={schedule?.missing} />
        </span>
      )}
    </section>
  );
}
