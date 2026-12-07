'use client';

import { Box } from '@mui/material';
import { useConfirmDelete } from '@/app/components/useConfirmDelete';
import { useAttentionFocus } from '@/app/hooks/useAttentionFocus';
import { SubscriptionsContent } from './components/SubscriptionsContent';
import { useReceiptPrefill } from './hooks/useReceiptPrefill';
import { useSubscriptionsPage } from './hooks/useSubscriptionsPage';

export default function SubscriptionsPage() {
  const state = useSubscriptionsPage();
  useAttentionFocus();
  useReceiptPrefill(state.openCreate, state.setFormData, state.workspaceCurrency);
  const confirmDelete = useConfirmDelete(
    state.subscriptions.map(({ id, vendorName }) => ({ id, name: vendorName })),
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
      <SubscriptionsContent {...state} handleDelete={confirmDelete.ask} />
      {confirmDelete.dialog}
    </Box>
  );
}
