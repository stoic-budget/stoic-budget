'use client';

import Box from '@mui/material/Box';
import { useConfirmDelete } from '@/app/components/useConfirmDelete';
import { useAttentionFocus } from '@/app/hooks/useAttentionFocus';
import { BudgetsContent } from './components/BudgetsContent';
import { useBudgetsPage } from './hooks/useBudgetsPage';

export default function BudgetsPage() {
  const state = useBudgetsPage();
  // Stoic advice links here with ?focus=stoic:<class> or category:<id>.
  useAttentionFocus();
  const confirmDelete = useConfirmDelete(state.budgets, state.handleDelete);

  return (
    <Box
      component="main"
      sx={{
        minHeight: 'calc(var(--seneca-viewport-height, 100vh) - var(--global-nav-height,0px))',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <BudgetsContent {...state} handleDelete={confirmDelete.ask} />
      {confirmDelete.dialog}
    </Box>
  );
}
