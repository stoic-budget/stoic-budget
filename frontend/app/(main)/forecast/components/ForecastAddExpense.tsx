'use client';

import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useQueryClient } from '@tanstack/react-query';

import { CreatePayableDrawer } from '@/app/(main)/statements/components/payables/CreatePayableDrawer';
import { usePayableActions } from '@/app/(main)/statements/components/payables/hooks/usePayableActions';
import { usePayablesLabels } from '@/app/(main)/statements/components/payables/hooks/usePayablesLabels';
import { Plus } from '@/app/components/icons';
import { Button } from '@/app/components/ui/button';
import { useWorkspace } from '@/app/contexts/WorkspaceContext';
import { useIntlayer } from '@/app/i18n';
import { FALLBACK_CURRENCY } from '@/app/lib/currency';

/**
 * A known future cost is a bill with a date, and the forecast already counts those: this puts
 * the existing bill form where the question is asked, and says so in one line.
 */
export function ForecastAddExpense() {
  const t = useIntlayer('forecastAddExpense');
  const { currentWorkspace } = useWorkspace();
  const queryClient = useQueryClient();
  const { labels } = usePayablesLabels('payable');
  const actions = usePayableActions({
    direction: 'payable',
    reload: () => queryClient.invalidateQueries({ queryKey: ['forecast'] }),
    toasts: labels.toasts,
  });

  return (
    <>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, mb: 2 }}>
        <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>{t.hint}</Typography>
        <Button variant="ghost" size="sm" onClick={actions.openCreateDrawer}>
          <Plus size={16} aria-hidden />
          {t.add}
        </Button>
      </Box>
      <CreatePayableDrawer
        open={actions.drawerOpen}
        payable={actions.editingPayable}
        direction="payable"
        defaultCurrency={(currentWorkspace?.currency || FALLBACK_CURRENCY).toUpperCase()}
        saving={actions.saving}
        onClose={actions.closeDrawer}
        onSubmit={actions.handleSave}
        labels={labels.drawer}
      />
    </>
  );
}
