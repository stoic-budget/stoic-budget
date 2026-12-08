'use client';

import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { QuoteThumbs } from '@/app/components/insights/QuoteThumbs';
import type { DailyQuote } from '@/app/hooks/useDailyQuote';
import { useIntlayer } from '@/app/i18n';

/**
 * The quote of the day, set on the Advice page: under the advice it was picked
 * for, or above the list when that advice is not on it. A quiet italic line
 * with its source and the thumbs that steer tomorrow's pick.
 */
export function AdviceQuote({
  quote,
  inRow = false,
}: {
  quote: DailyQuote;
  /** Under an advice row: indented to the row's text, no frame of its own. */
  inRow?: boolean;
}): React.JSX.Element {
  const t = useIntlayer('insights');
  return (
    <Box
      component="figure"
      aria-label={t.quoteLabel.value}
      sx={{
        m: 0,
        display: 'flex',
        alignItems: 'flex-start',
        gap: 1,
        ...(inRow
          ? // 16px row padding + 18px mark + 12px gap: the quote starts under the title.
            { flexBasis: '100%', pl: '46px', pr: 2, pb: 1.5, mt: -1 }
          : // Above the list: as wide as the list, so the thumbs stay by the words.
            { mb: 3, maxWidth: 760 }),
      }}
    >
      <Box sx={{ minWidth: 0, flexGrow: 1 }}>
        <Typography
          component="blockquote"
          variant="body2"
          sx={{ m: 0, fontStyle: 'italic', color: 'text.primary' }}
        >
          {quote.quote.text}
        </Typography>
        <Typography component="figcaption" variant="caption" sx={{ color: 'text.secondary' }}>
          — {quote.quote.author},{' '}
          <Box
            component="a"
            href={quote.quote.sourceUrl}
            target="_blank"
            rel="noreferrer"
            sx={{ color: 'inherit' }}
          >
            {quote.quote.source}
          </Box>
        </Typography>
      </Box>
      <Box sx={{ display: 'flex', flexShrink: 0, mt: -0.5 }}>
        <QuoteThumbs quoteId={quote.quote.id} vote={quote.vote} />
      </Box>
    </Box>
  );
}
