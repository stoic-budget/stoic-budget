'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { useIntlayer } from '@/app/i18n';
import type { Category } from '../category-labels';
import { useBusinessCategoriesNote } from '../hooks/useBusinessCategoriesNote';

/** "Business categories are off in a home workspace · Turn on", above the list. */
export function BusinessCategoriesNote({
  categories,
}: {
  categories: Category[];
}): React.JSX.Element | null {
  const t = useIntlayer('businessCategoriesNote');
  const { show, busy, turnOn } = useBusinessCategoriesNote(categories);
  if (!show) return null;
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, mb: 2, px: 2.5 }}>
      <Typography variant="body2" color="text.secondary">
        {t.text.value}
      </Typography>
      <Button variant="text" size="small" disabled={busy} onClick={() => void turnOn()}>
        {t.turnOn.value}
      </Button>
    </Box>
  );
}
