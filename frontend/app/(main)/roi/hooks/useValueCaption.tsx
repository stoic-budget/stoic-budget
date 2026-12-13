'use client';

import Box from '@mui/material/Box';
import { useIntlayer } from '@/app/i18n';
import { excludesCrypto, isMeasured, leftOutOfReturn } from '../returns-display';
import type { ReturnsData, ReturnsSource } from './useReturns';

/** Two lines at most: a dozen accounts must not stretch the card on a phone. */
const CLAMP_SX = {
  display: '-webkit-box',
  WebkitLineClamp: 2,
  WebkitBoxOrient: 'vertical',
  overflow: 'hidden',
} as const;

/**
 * What stands under "Value now": that nothing could be measured, the accounts
 * held but left out of the return with what each is worth, and crypto, each on
 * a line of its own (#1377). Undefined when there is nothing to say.
 */
export function useValueCaption(
  data: ReturnsData,
  money: (value: number | null) => string,
  sourceName: (source: ReturnsSource) => string,
): React.ReactNode {
  const t = useIntlayer('roiPage');
  const leftOut = leftOutOfReturn(data);
  const measured = isMeasured(data);
  const crypto = excludesCrypto(data);
  if (measured && leftOut.length === 0 && !crypto) {
    return undefined;
  }
  const list = leftOut.map(source => `${sourceName(source)} ${money(source.endValue)}`).join(', ');
  // A function, so a "$" in a name is not read as a replacement pattern.
  const held = t.alsoHeldCaption.value.replace('{{list}}', () => list);
  return (
    <>
      {!measured && (
        <Box component="span" sx={{ display: 'block' }}>
          {t.nothingMeasured}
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
