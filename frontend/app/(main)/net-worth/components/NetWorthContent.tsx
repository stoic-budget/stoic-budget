'use client';

import Box from '@mui/material/Box';
import Link from 'next/link';
import { ChevronRight } from '@/app/components/icons';
import { LoadError } from '@/app/components/ui/load-error';
import { useAttentionFocus } from '@/app/hooks/useAttentionFocus';
import { useIntlayer, useLocale } from '@/app/i18n';
import { FALLBACK_CURRENCY } from '@/app/lib/currency';
import { useNetWorth } from '../hooks/useNetWorth';
import { NetWorthBreakdown } from './NetWorthBreakdown';
import { NetWorthControls } from './NetWorthControls';
import { NetWorthFigures } from './NetWorthFigures';
import { NetWorthHeadline } from './NetWorthHeadline';
import { NetWorthRangeTabs } from './NetWorthRangeTabs';
import { NetWorthSkeleton } from './NetWorthSkeleton';
import { cardSx } from './net-worth-ui';

export function NetWorthContent() {
  const t = useIntlayer('netWorthPage');
  // The id outlives `?focus=`, which is cleared before the breakdown has its data.
  const focus = useAttentionFocus();
  const { locale } = useLocale();
  const {
    data,
    isPending,
    isFetching,
    error,
    range,
    custom,
    view,
    excluded,
    setRange,
    setCustom,
    setView,
    setExcluded,
    denominate,
    setDenominate,
    classify,
  } = useNetWorth();

  const currency = data?.currency ?? FALLBACK_CURRENCY;
  // Measured in metal, the figures are ounces; the money ones stay untouched
  // underneath, so the toggle changes the unit and nothing else.
  const inMetal = denominate ? (data?.denominated ?? null) : null;
  const hasData = Boolean(data && (data.assetsTotal !== 0 || data.liabilitiesTotal !== 0));

  return (
    <Box sx={{ px: { xs: 2, md: 4 }, pt: 'var(--seneca-page-top, 24px)', pb: 3, width: '100%' }}>
      <NetWorthControls
        currency={currency}
        custom={custom}
        view={view}
        window={data ? { from: data.from, to: data.to } : null}
        lines={data?.assetLines ?? (isPending ? null : [])}
        excluded={excluded}
        denominate={denominate}
        setCustom={setCustom}
        setView={setView}
        setExcluded={setExcluded}
        setDenominate={setDenominate}
      />

      {isPending && <NetWorthSkeleton />}

      {error && <LoadError spacing={2}>{t.error}</LoadError>}

      {data && (
        <Box
          sx={{
            display: 'flex',
            flexDirection: 'column',
            gap: 3,
            // Фоновое обновление не гасит карточки скелетоном — только приглушает.
            opacity: isFetching ? 0.6 : 1,
            transition: 'opacity 150ms ease',
          }}
        >
          {/* Read top to bottom: the total over its window, its sides and what
              moved it, then the total taken apart. Editing what is held lives
              on its own page. */}
          <NetWorthHeadline
            data={data}
            inMetal={inMetal}
            denominate={denominate}
            view={view}
            locale={locale}
            footer={
              <NetWorthRangeTabs range={range} isCustom={custom !== null} onChange={setRange} />
            }
            // An empty balance sheet has nothing to split: the headline's empty state says so once.
            figures={hasData ? <NetWorthFigures data={data} locale={locale} /> : undefined}
          />

          {hasData && (
            <NetWorthBreakdown data={data} locale={locale} classify={classify} focus={focus} />
          )}

          <Box
            component={Link}
            href="/holdings"
            sx={{
              ...cardSx,
              py: 2,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: 15,
              fontWeight: 500,
              color: 'text.primary',
              textDecoration: 'none',
              '&:hover': { borderColor: 'var(--primary)' },
            }}
          >
            {t.holdingsLink}
            <ChevronRight size={18} color="var(--text-muted)" aria-hidden />
          </Box>
        </Box>
      )}
    </Box>
  );
}
