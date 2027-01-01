'use client';

import Box from '@mui/material/Box';
import Link from 'next/link';
import { earliestDay, SetRateLink } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import { NoticeLine } from '@/app/components/ui/notice-line';
import { useIntlayer } from '@/app/i18n';
import type { ReturnsData, ReturnsFlag, ReturnsFlagCode, ReturnsSource } from '../hooks/useReturns';
import { flagSubject } from '../returns-display';

/** Flags that keep something out of the figures, as opposed to ones that only qualify them. */
const BLOCKING: ReadonlySet<ReturnsFlagCode> = new Set([
  'opening_value_unknown',
  'no_contributions',
  'metal_cost_missing',
  'missing_fx',
  // Not left out, but shown in another currency than its label: worth a warning, unlike the crypto notes.
  'crypto_face_value',
]);

/** Flags fixed on the Holdings page, where the holdings, lots and wallets are. */
const FIXED_ON_HOLDINGS: ReadonlySet<ReturnsFlagCode> = new Set([
  'stale_price',
  'manual_price',
  'metal_cost_missing',
  'no_contributions',
]);

/** The day to rate for a `missing_fx` flag: the first one a currency it names needs. */
const dayFor = (flag: ReturnsFlag, missing: ReturnsData['missing']): string | undefined => {
  const named = flag.detail?.split(', ') ?? [];
  const own = missing.filter(gap => named.includes(gap.currency));
  return earliestDay(own.length > 0 ? own : missing);
};

interface ReturnsFlagsProps {
  flags: ReturnsFlag[];
  missing: ReturnsData['missing'];
  sources: ReturnsSource[];
  sourceName: (source: ReturnsSource) => string;
}

/** What the figures stand on, said plainly, with where to fix it. */
export function ReturnsFlags({ flags, missing, sources, sourceName }: ReturnsFlagsProps) {
  const t = useIntlayer('roiPage');
  if (flags.length === 0) {
    return null;
  }

  const texts: Record<ReturnsFlagCode, string> = {
    stale_price: t.flagStalePrice.value,
    manual_price: t.flagManualPrice.value,
    missing_fx: t.flagMissingFx.value,
    metal_cost_missing: t.flagMetalCostMissing.value,
    opening_value_unknown: t.flagOpeningValueUnknown.value,
    no_contributions: t.flagNoContributions.value,
    crypto_not_in_return: t.flagCryptoNotInReturn.value,
    crypto_basis_incomplete: t.flagCryptoBasisIncomplete.value,
    crypto_unpriced: t.flagCryptoUnpriced.value,
    crypto_face_value: t.flagCryptoFaceValue.value,
    xirr_no_solution: t.flagXirrNoSolution.value,
  };

  // Blocking flags first: they change the figures, the rest only qualify them.
  const ordered = [...flags].sort(
    (left, right) => Number(BLOCKING.has(right.code)) - Number(BLOCKING.has(left.code)),
  );

  return (
    <Box
      component="ul"
      data-testid="returns-flags"
      sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, m: 0, p: 0, listStyle: 'none' }}
    >
      {ordered.map(flag => (
        <li key={`${flag.code}-${flag.sourceId ?? ''}-${flag.detail ?? ''}`}>
          <NoticeLine
            tone={BLOCKING.has(flag.code) ? 'warning' : 'info'}
            action={
              FIXED_ON_HOLDINGS.has(flag.code) ? (
                <Link href="/holdings" style={{ whiteSpace: 'nowrap', fontSize: 14 }}>
                  {t.openHoldings}
                </Link>
              ) : undefined
            }
          >
            {texts[flag.code].replace('{{detail}}', flagSubject(flag, sources, sourceName))}
            {flag.code === 'missing_fx' && (
              <>
                {' '}
                <SetRateLink day={dayFor(flag, missing)} gaps={missing} />
              </>
            )}
          </NoticeLine>
        </li>
      ))}
    </Box>
  );
}
