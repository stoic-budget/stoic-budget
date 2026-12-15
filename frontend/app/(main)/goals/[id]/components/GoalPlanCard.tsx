'use client';

import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import type React from 'react';
import { MissingRatesNote } from '@/app/(main)/reports/components/cash-flow/MissingRatesNote';
import {
  fillTemplateNodes,
  PRIVATE_CLASS,
  PrivateAmount,
} from '@/app/components/ui/private-amount';
import { useIntlayer } from '@/app/i18n';
import type { GoalPlanResponse, GoalPlanStatus } from '@/app/lib/goals-api';
import { tokens } from '@/lib/theme-tokens';
import { formatGoalDate, formatGoalMonth, formatMonthCount } from './goal-dates';

export interface GoalPlanCardProps {
  plan: GoalPlanResponse;
  locale: string;
  /** Formats an amount already converted to the workspace currency. */
  formatAmount: (value: number) => string;
}

/**
 * What the goal demands per month, what it is actually getting, and whether the
 * income left over after the existing budgets can carry either number.
 *
 * The three figures are shown side by side on purpose: a required amount means
 * nothing without the free cash flow it has to come out of, and a pace means
 * nothing without the date it is racing.
 */
export function GoalPlanCard({ plan, locale, formatAmount }: GoalPlanCardProps): React.JSX.Element {
  const t = useIntlayer('goalDetailPage');
  const rates = useIntlayer('reportsPage');

  // A currency with no rate leaves every figure of the plan unknown: say which, and stop there.
  if (plan.status === 'unknown') {
    return (
      <Box
        sx={{
          border: '1px solid',
          borderColor: 'divider',
          borderRadius: tokens.radius.md,
          bgcolor: 'background.paper',
          p: 2.5,
          mt: 3,
        }}
      >
        <Typography sx={{ fontSize: 15, fontWeight: 500, color: 'var(--foreground)', mb: 1 }}>
          {t.planTitle}
        </Typography>
        <MissingRatesNote
          missing={plan.missing}
          message={
            (rates.labels as Record<string, { value?: string } | undefined>).cfRatesNeeded?.value ??
            ''
          }
        />
      </Box>
    );
  }

  const statusLabels: Record<Exclude<GoalPlanStatus, 'unknown'>, string> = {
    reached: t.statusReached.value,
    on_track: t.statusOnTrack.value,
    tight: t.statusTight.value,
    not_feasible: t.statusNotFeasible.value,
    no_deadline: t.statusNoDeadline.value,
    overdue: t.statusOverdue.value,
  };

  const subtitle =
    plan.status === 'overdue' && plan.targetDate
      ? t.planWasDue.value.replace('{{date}}', formatGoalDate(plan.targetDate, locale))
      : plan.targetDate && plan.monthsLeft !== null
        ? t.planUntil.value
            .replace('{{months}}', formatMonthCount(plan.monthsLeft, locale))
            .replace('{{date}}', formatGoalDate(plan.targetDate, locale))
        : null;

  // The saved amount can be non-zero while the pace is zero: pace only reads
  // complete months, so money added this month (or long ago) is not in it.
  const paceHint =
    plan.pace.monthsObserved === 0
      ? t.planPaceNoHistory.value
      : plan.pace.perMonth === 0
        ? t.planPaceNone.value
        : undefined;

  const free = plan.capacity.free ?? 0;

  // "On track" and "Tight" only say the money could be found. Whether it is being put aside is
  // the verdict's to say; while there is none, no word at all rather than one that may mislead.
  // The same for a young goal whose partial first month still makes the forecast below late.
  const badge =
    plan.status !== 'on_track' && plan.status !== 'tight'
      ? { label: statusLabels[plan.status], tone: statusTone(plan.status) }
      : plan.verdict === 'behind' || plan.verdict === 'stalled'
        ? { label: t.statusBehind.value, tone: 'var(--attention)' }
        : plan.verdict === 'fine' && !plan.forecast.monthsLate
          ? { label: statusLabels[plan.status], tone: statusTone(plan.status) }
          : null;

  return (
    <Box
      sx={{
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: tokens.radius.md,
        bgcolor: 'background.paper',
        p: 2.5,
        mt: 3,
      }}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 1,
          flexWrap: 'wrap',
          mb: 2.5,
        }}
      >
        <Box>
          <Typography sx={{ fontSize: 15, fontWeight: 500, color: 'var(--foreground)' }}>
            {t.planTitle}
          </Typography>
          {subtitle && (
            <Typography sx={{ fontSize: 13, color: 'var(--text-muted)', mt: 0.25 }}>
              {subtitle}
            </Typography>
          )}
        </Box>
        {/* The one signal on the card: a dot and a word. Every figure below
            stays ink, so the verdict is not repeated three times in red. */}
        {badge && (
          <Box
            component="span"
            sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, fontSize: 14 }}
          >
            <Box
              component="span"
              aria-hidden
              sx={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                bgcolor: badge.tone,
              }}
            />
            <Box component="span" sx={{ color: 'var(--foreground)' }}>
              {badge.label}
            </Box>
          </Box>
        )}
      </Box>

      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' },
          gap: 2.5,
        }}
      >
        <Stat
          label={t.planRequired}
          value={
            // Past its date there are no months left to spread the rest over.
            plan.requiredPerMonth === null || plan.status === 'overdue' ? (
              '—'
            ) : (
              <PrivateAmount>{formatAmount(plan.requiredPerMonth)}</PrivateAmount>
            )
          }
        />
        <Stat
          label={t.planPace}
          value={
            plan.pace.monthsObserved === 0 || plan.pace.perMonth === null ? (
              '—'
            ) : (
              <PrivateAmount>{formatAmount(plan.pace.perMonth)}</PrivateAmount>
            )
          }
          hint={paceHint}
        />
        <Stat
          label={t.planForecast}
          value={plan.forecast.month ? formatGoalMonth(plan.forecast.month, locale) : '—'}
          hint={
            !plan.forecast.month
              ? // With months behind it the pace column already says nothing came in.
                plan.pace.monthsObserved === 0
                ? t.planNoHistory.value
                : undefined
              : plan.forecast.monthsLate
                ? t.planLate.value.replace('{{count}}', String(plan.forecast.monthsLate))
                : undefined
          }
        />
        <Stat
          label={t.planFree}
          value={<PrivateAmount>{formatAmount(free)}</PrivateAmount>}
          hint={free < 0 ? t.planOverCommitted.value : undefined}
        />
      </Box>

      {/* Only the shortfall is called out. A plan that fits needs no commentary,
          and repeating "you have room" on every goal trains the eye to skip it.
          The gap is required − free, so with free below zero it is larger than
          the required amount; the second line says where the difference is. */}
      {plan.status !== 'overdue' &&
        plan.gap !== null &&
        plan.gap > 0 &&
        plan.requiredPerMonth !== null && (
          <Box sx={{ mt: 2.5, pt: 2, borderTop: '1px solid', borderColor: 'divider' }}>
            <Typography sx={{ fontSize: 14, color: 'var(--foreground)' }}>
              {t.planGap}:{' '}
              <Box
                component="span"
                className={PRIVATE_CLASS}
                sx={{ fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}
              >
                {formatAmount(plan.gap)}
              </Box>
            </Typography>
            <Typography sx={{ fontSize: 13, color: 'var(--text-muted)', mt: 0.25 }}>
              {free < 0
                ? fillTemplateNodes(t.planGapOverCommitted.value, {
                    required: formatAmount(plan.requiredPerMonth),
                    overflow: formatAmount(-free),
                  })
                : fillTemplateNodes(t.planGapShort.value, {
                    required: formatAmount(plan.requiredPerMonth),
                    free: formatAmount(free),
                  })}
            </Typography>
          </Box>
        )}
    </Box>
  );
}

function Stat({
  label,
  value,
  hint,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  hint?: string;
}): React.JSX.Element {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography sx={{ fontSize: 13, color: 'var(--text-muted)' }}>{label}</Typography>
      <Typography
        sx={{
          fontSize: 20,
          fontWeight: 500,
          color: 'var(--foreground)',
          fontVariantNumeric: 'tabular-nums',
          mt: 0.25,
        }}
      >
        {value}
      </Typography>
      {hint && (
        <Typography sx={{ fontSize: 13, color: 'var(--text-muted)', mt: 0.25 }}>{hint}</Typography>
      )}
    </Box>
  );
}

/** Sage for good news, ochre for attention, terracotta for a plan that does not fit. */
function statusTone(status: Exclude<GoalPlanStatus, 'unknown'>): string {
  switch (status) {
    case 'reached':
    case 'on_track':
      return 'var(--money-up)';
    case 'tight':
      return 'var(--attention)';
    case 'not_feasible':
    case 'overdue':
      return 'var(--money-down)';
    case 'no_deadline':
      return 'var(--text-muted)';
  }
}
