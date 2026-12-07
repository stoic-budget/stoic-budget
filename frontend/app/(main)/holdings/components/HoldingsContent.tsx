'use client';

import Box from '@mui/material/Box';
import Skeleton from '@mui/material/Skeleton';
import { useRouter, useSearchParams } from 'next/navigation';
import { AllocationMixCard } from '@/app/(main)/net-worth/components/AllocationMixCard';
import { InvestmentsCard } from '@/app/(main)/net-worth/components/InvestmentsCard';
import { MetalsCard } from '@/app/(main)/net-worth/components/MetalsCard';
import { ONE_ROW } from '@/app/(main)/net-worth/components/NetWorthBreakdown';
import { PropertyCard } from '@/app/(main)/net-worth/components/property/PropertyCard';
import { useNetWorthPreset } from '@/app/(main)/net-worth/hooks/useNetWorth';
import { LoadError } from '@/app/components/ui/load-error';
import { PageTitle } from '@/app/components/ui/page-title';
import { TextTabs } from '@/app/components/ui/text-tabs';
import { useIntlayer, useLocale } from '@/app/i18n';

type Tab = 'investments' | 'metals' | 'property';

/**
 * What is held and how it is kept: investments with their trades, metals with
 * their lots, property with its loans. Net worth only reads these; the
 * editing lives here, one kind at a time.
 */
export function HoldingsContent() {
  const t = useIntlayer('netWorthPage');
  const property = useIntlayer('netWorthProperty');
  const { locale } = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();
  // Property lines and the home currency come with net worth.
  const { data, error } = useNetWorthPreset('30d');
  const properties = data?.properties ?? [];

  const tabs: Array<{ value: Tab; label: string }> = [
    { value: 'investments', label: t.investmentsTitle.value },
    { value: 'metals', label: t.metalsTitle.value },
    ...(properties.length > 0 ? [{ value: 'property' as const, label: property.title.value }] : []),
  ];
  const asked = searchParams.get('tab');
  const tab = tabs.find(entry => entry.value === asked)?.value ?? 'investments';
  const setTab = (next: Tab): void =>
    router.replace(next === 'investments' ? '?' : `?tab=${next}`, { scroll: false });

  return (
    <Box sx={{ px: { xs: 2, md: 4 }, pt: 'var(--seneca-page-top, 24px)', pb: 3, width: '100%' }}>
      <Box
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 2,
          justifyContent: 'flex-end',
          alignItems: 'center',
          mb: 3,
        }}
      >
        <PageTitle path="/holdings" />
        <Box sx={{ ...ONE_ROW, width: { xs: '100%', sm: 'auto' } }}>
          <TextTabs<Tab>
            value={tab}
            onChange={setTab}
            options={tabs}
            ariaLabel={t.holdingsTitle.value}
          />
        </Box>
      </Box>

      {error && !data ? (
        <LoadError>{t.error}</LoadError>
      ) : !data ? (
        <Skeleton variant="rounded" height={240} />
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          {tab === 'investments' && (
            <>
              <AllocationMixCard locale={locale} excluded={[]} />
              <InvestmentsCard currency={data.currency} locale={locale} />
            </>
          )}
          {tab === 'metals' && <MetalsCard currency={data.currency} locale={locale} />}
          {tab === 'property' && (
            <PropertyCard properties={properties} currency={data.currency} locale={locale} />
          )}
        </Box>
      )}
    </Box>
  );
}
