'use client';

import { Box } from '@mui/material';
import { PageTitle } from '@/app/components/ui/page-title';
import { useIntlayer } from '@/app/i18n';
import { SubscriptionsSwitch } from '../components/SubscriptionsSwitch';
import { HabitsContent } from './components/HabitsContent';

/** Habits, the second page of the Subscriptions section: only the viewer sees theirs. */
export default function HabitsPage() {
  const t = useIntlayer('habitsPage');
  return (
    <Box
      component="main"
      sx={{
        minHeight: 'calc(var(--seneca-viewport-height, 100vh) - var(--global-nav-height,0px))',
        px: { xs: 2, md: 4 },
        pt: 'var(--seneca-page-top, 16px)',
        pb: { xs: 2, md: 3 },
      }}
    >
      <Box sx={{ mb: 2 }}>
        <PageTitle path="/subscriptions" summary={t.tabs.habits.value} />
        <SubscriptionsSwitch current="habits" />
      </Box>
      <HabitsContent />
    </Box>
  );
}
