'use client';

import Box from '@mui/material/Box';
import { useConfirmDelete } from '@/app/components/useConfirmDelete';
import { useAttentionFocus } from '@/app/hooks/useAttentionFocus';
import { useLocale } from '@/app/i18n';
import { localizeStatementCategoryName } from '@/app/lib/statement-categories';
import { BudgetsContent } from './components/BudgetsContent';
import { useBudgetsPage } from './hooks/useBudgetsPage';

export default function BudgetsPage() {
  const state = useBudgetsPage();
  // Stoic advice links here with ?focus=stoic:<class> or category:<id>.
  useAttentionFocus();
  const { locale } = useLocale();
  // Named as the card names it.
  const confirmDelete = useConfirmDelete(
    state.budgets.map(({ id, name }) => ({
      id,
      name: localizeStatementCategoryName(name, locale),
    })),
    state.handleDelete,
  );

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
