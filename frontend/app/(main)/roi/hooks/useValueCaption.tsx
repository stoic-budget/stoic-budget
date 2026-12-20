'use client';

import Box from '@mui/material/Box';
import { useIntlayer } from '@/app/i18n';
import {
  excludesCrypto,
  leftOutOfReturn,
  missingRateCurrencies,
  unmeasuredReason,
} from '../returns-display';
import type { ReturnsData, ReturnsSource } from './useReturns';

/** Two lines at most: a dozen accounts must not stretch the card on a phone. */
const CLAMP_SX = {
  display: '-webkit-box',
  WebkitLineClamp: 2,
  WebkitBoxOrient: 'vertical',
  overflow: 'hidden',
} as const;

/**
 * Why the headline has no figures, in words: the currencies with no rate, or
 * that no account is in the return. Null while it has them.
 */
export function useUnmeasuredText(data: ReturnsData): string | null {
  const t = useIntlayer('roiPage');
  const reason = unmeasuredReason(data);
  if (reason === 'rate') {
    const currencies = missingRateCurrencies(data).join(', ');
    return t.flagMissingFx.value.replace('{{detail}}', () => currencies);
  }
  return reason === 'none' ? t.nothingMeasured.value : null;
}

/**
 * What stands under "Value now": why it has no figure, the accounts held but
 * left out of the return with what each is worth (or which rate it lacks),
 * and crypto, each on a line of its own (#1377). Undefined when there is
 * nothing to say.
 */
export function useValueCaption(
  data: ReturnsData,
  money: (value: number | null) => string,
  sourceName: (source: ReturnsSource) => string,
): React.ReactNode {
  const t = useIntlayer('roiPage');
  const why = useUnmeasuredText(data);
  const leftOut = leftOutOfReturn(data);
  const crypto = excludesCrypto(data);
  if (why === null && leftOut.length === 0 && !crypto) {
    return undefined;
  }
  const worth = (source: ReturnsSource): string => {
    if (source.endValue !== null) return money(source.endValue);
    const currencies = missingRateCurrencies(data, source.id).join(', ');
    return currencies ? `— ${t.noRateFor.value.replace('{{currency}}', () => currencies)}` : '—';
  };
  const list = leftOut.map(source => `${sourceName(source)} ${worth(source)}`).join(', ');
  // A function, so a "$" in a name is not read as a replacement pattern.
  const held = t.alsoHeldCaption.value.replace('{{list}}', () => list);
  return (
    <>
      {why && (
        <Box component="span" sx={{ display: 'block' }}>
          {why}
        </Box>
      )}
      {leftOut.length > 0 && (
        <Box component="span" title={held} sx={CLAMP_SX}>
          {held}
        </Box>
      )}
      {crypto && (
        <Box component="span" sx={{ display: 'block' }}>
          {t.cryptoExcludedCaption}
        </Box>
      )}
    </>
  );
}
