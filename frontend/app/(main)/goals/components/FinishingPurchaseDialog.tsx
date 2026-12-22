'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Skeleton from '@mui/material/Skeleton';
import Typography from '@mui/material/Typography';
import { ModalShell } from '@/app/components/ui/modal-shell';
import { PrivateAmount } from '@/app/components/ui/private-amount';
import { useIntlayer, useLocale } from '@/app/i18n';
import { usePayeeName } from '@/app/lib/use-payee-name';
import { formatStoredDate } from '@/app/lib/user-format-store';
import { tokens } from '@/lib/theme-tokens';
import { useFinishingPurchase } from '../hooks/useFinishingPurchase';
import type { Goal } from '../hooks/useGoals';
import { formatGoalMoney } from './goal-money';

/** Asked once a goal is marked done. Closing it is the same as Skip. */
export function FinishingPurchaseDialog({ goal, onClose }: { goal: Goal; onClose: () => void }) {
  const t = useIntlayer('goalsPage');
  const { locale } = useLocale();
  const payeeName = usePayeeName();
  const { candidates, loading, saving, pick, addExpense } = useFinishingPurchase(goal, onClose);

  return (
    <ModalShell
      isOpen
      onClose={onClose}
      size="sm"
      title={t.purchaseQuestion.value}
      demoNotice={false}
      contentSx={{ px: 2, pb: 2 }}
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        {loading && <Skeleton variant="rounded" height={52} />}
        {!loading && candidates.length === 0 && (
          <Typography variant="body2" sx={{ color: 'var(--text-muted)' }}>
            {t.noPurchaseCandidates}
          </Typography>
        )}
        {candidates.map(row => (
          <Button
            key={row.id}
            variant="outlined"
            color="inherit"
            disabled={saving}
            onClick={() => pick(row.id)}
            sx={{
              justifyContent: 'space-between',
              gap: 2,
              textAlign: 'left',
              borderColor: 'divider',
              borderRadius: tokens.radius.md,
              py: 1,
            }}
          >
            <Box component="span" sx={{ minWidth: 0 }}>
              <Typography component="span" variant="body2" noWrap sx={{ display: 'block' }}>
                {payeeName(row.name)}
              </Typography>
              <Typography
                component="span"
                variant="caption"
                sx={{ display: 'block', color: 'var(--text-muted)' }}
              >
                {formatStoredDate(row.date)}
              </Typography>
            </Box>
            <Typography
              component="span"
              variant="body2"
              sx={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}
            >
              <PrivateAmount>{formatGoalMoney(row.amount, row.currency, locale)}</PrivateAmount>
            </Typography>
          </Button>
        ))}
      </Box>
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1, mt: 2, flexWrap: 'wrap' }}>
        <Button onClick={onClose} sx={{ color: 'var(--text-muted)' }}>
          {t.skip}
        </Button>
        <Button variant="contained" disabled={saving} onClick={addExpense}>
          {t.addExpense}
        </Button>
      </Box>
    </ModalShell>
  );
}
