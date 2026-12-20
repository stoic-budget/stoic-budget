'use client';
import { Box, Button, Chip, Typography } from '@mui/material';
import { fillTemplateNodes } from '@/app/components/ui/private-amount';
import { useIntlayer } from '@/app/i18n';
import type { SubscriptionItem } from '../hooks/useSubscriptionsPage';
import { formatAmount } from './subscriptions-format';

/** "6 USD per use (4)": what one use costs, once the counter has a tap. */
export function CostPerUseLine({ subscription }: { subscription: SubscriptionItem }) {
  const t = useIntlayer('subscriptionsPage');
  if (typeof subscription.costPerUse !== 'number') return null;
  const template = t.costPerUse.value.replaceAll('{{count}}', String(subscription.usageCount ?? 0));
  return (
    <Typography variant="body2" sx={{ color: 'text.secondary' }}>
      {fillTemplateNodes(template, {
        amount: formatAmount(subscription.costPerUse, subscription.currency),
      })}
    </Typography>
  );
}

/**
 * "Used it" and "Set aside X/month" (or the linked savings goal) for a running
 * subscription: the phone card and the desktop drawer show the same pair.
 */
export function SubscriptionUsageActions({
  subscription,
  onUse,
  onSinkingFund,
}: {
  subscription: SubscriptionItem;
  onUse?: () => void;
  onSinkingFund?: () => void;
}) {
  const t = useIntlayer('subscriptionsPage');
  // The server's figure, counted as the savings goal it creates counts months.
  const setAside = subscription.monthlySetAside;
  return (
    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
      {onUse && (
        <Button size="small" variant="outlined" color="inherit" onClick={onUse}>
          {t.usedIt}
        </Button>
      )}
      {setAside !== null &&
        (subscription.sinkingGoalId ? (
          <Chip label={t.sinkingFundLinked.value} size="small" variant="outlined" />
        ) : (
          onSinkingFund && (
            <Button size="small" variant="outlined" color="inherit" onClick={onSinkingFund}>
              {/* One text run: as flex items of the button its words lost their space. */}
              <span>
                {fillTemplateNodes(t.setAside.value, {
                  amount: formatAmount(setAside, subscription.currency),
                })}
              </span>
            </Button>
          )
        ))}
    </Box>
  );
}
