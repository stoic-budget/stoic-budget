import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useIntlayer, useLocale } from '@/app/i18n';
import { plural } from '@/app/lib/plural';
import type { ForecastData } from '../hooks/useForecast';

const NOTE = {
  noEverydaySpending: 'caveatNoEverydaySpending',
  derivedBalance: 'caveatDerivedBalance',
} as const;

/**
 * Says the forecast is rough when what it stands on is thin, so a confident
 * runway is not taken at its word: an ochre dot, a title and one line per reason.
 */
export function ForecastCaveats({
  caveats,
  monthsObserved,
}: Pick<ForecastData, 'caveats' | 'monthsObserved'>) {
  const t = useIntlayer('forecastPage');
  const { locale } = useLocale();
  if (caveats.length === 0) return null;
  // How many months had data decides the wording: "1 of the last 3 months has data".
  const note = (caveat: ForecastData['caveats'][number]) =>
    caveat === 'shortHistory'
      ? plural(locale, monthsObserved, {
          one: t.caveatShortHistoryOne.value,
          few: t.caveatShortHistoryFew.value,
          many: t.caveatShortHistoryMany.value,
        })
      : t[NOTE[caveat]].value;
  return (
    <Box role="note" sx={{ display: 'flex', gap: 1.25, alignItems: 'baseline' }}>
      <Box
        aria-hidden
        sx={{
          width: 8,
          height: 8,
          borderRadius: '50%',
          flexShrink: 0,
          bgcolor: 'var(--attention)',
          transform: 'translateY(-1px)',
        }}
      />
      <Box sx={{ display: 'grid', gap: 0.25 }}>
        <Typography sx={{ fontSize: 14, fontWeight: 500 }}>{t.caveatsTitle}</Typography>
        {caveats.map(caveat => (
          <Typography key={caveat} sx={{ fontSize: 13, color: 'text.secondary' }}>
            {note(caveat)}
          </Typography>
        ))}
      </Box>
    </Box>
  );
}
