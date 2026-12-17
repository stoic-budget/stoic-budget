'use client';

import Button, { type ButtonProps } from '@mui/material/Button';
import { useState } from 'react';
import { useIntlayer } from '@/app/i18n';
import { useMergeDetectedSubscription } from '../hooks/useMergeDetectedSubscription';
import type { SubscriptionItem } from '../hooks/useSubscriptionsPage';
import { SubscriptionPickerDrawer } from './SubscriptionPickerDrawer';

interface MergeDetectedSubscriptionProps extends Pick<ButtonProps, 'className' | 'size' | 'sx'> {
  subscription: SubscriptionItem;
  disabled?: boolean;
  /** The detected one is gone; what showed it closes. */
  onMerged?: () => void;
}

/**
 * "Merge with an existing subscription" on a detected one: its payments and its
 * payee go to the one picked, and the detected one leaves the list.
 */
export function MergeDetectedSubscription({
  subscription,
  disabled,
  onMerged,
  ...button
}: MergeDetectedSubscriptionProps): React.JSX.Element {
  const t = useIntlayer('mergeIntoSubscription');
  const [open, setOpen] = useState(false);
  const { subscriptions, loading, merging, merge } = useMergeDetectedSubscription(
    subscription,
    open,
  );

  return (
    <>
      <Button variant="text" disabled={disabled} onClick={() => setOpen(true)} {...button}>
        {t.mergeWith}
      </Button>
      <SubscriptionPickerDrawer
        open={open}
        onClose={() => setOpen(false)}
        hint={t.hintDetected}
        subscriptions={subscriptions}
        loading={loading}
        busy={merging}
        vendorName={subscription.vendorName}
        onPick={target =>
          merge(target, () => {
            setOpen(false);
            onMerged?.();
          })
        }
      />
    </>
  );
}
