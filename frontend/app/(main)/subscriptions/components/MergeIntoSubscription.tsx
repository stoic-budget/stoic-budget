'use client';

import { Button } from '@mui/material';
import { useState } from 'react';
import { useIntlayer } from '@/app/i18n';
import { useMergeIntoSubscription } from '../hooks/useMergeIntoSubscription';
import type { PendingPayment, SubscriptionItem } from '../hooks/useSubscriptionsPage';
import { SubscriptionPickerDrawer } from './SubscriptionPickerDrawer';

interface MergeIntoSubscriptionProps {
  /** The payments of the subscription being added, a receipt's among them. */
  payments: PendingPayment[];
  /** What the new one is called: subscriptions of a like name are listed first. */
  vendorName: string;
  /** The payments went to another subscription: the add form has nothing left to do. */
  onMerged: () => void;
}

/**
 * "Merge with an existing subscription" under a new one's payments: picking one
 * records the payments on it instead of adding a second subscription.
 */
export function MergeIntoSubscription({
  payments,
  vendorName,
  onMerged,
}: MergeIntoSubscriptionProps): React.JSX.Element | null {
  const t = useIntlayer('mergeIntoSubscription');
  const [open, setOpen] = useState(false);
  const { subscriptions, loading, merging, merge } = useMergeIntoSubscription(open);

  if (payments.length === 0) return null;

  const pick = async (target: SubscriptionItem): Promise<void> => {
    if (await merge(target, payments)) {
      setOpen(false);
      onMerged();
    }
  };

  return (
    <>
      <Button
        variant="text"
        size="small"
        onClick={() => setOpen(true)}
        sx={{ alignSelf: 'flex-start', px: 0 }}
      >
        {t.mergeWith}
      </Button>
      <SubscriptionPickerDrawer
        open={open}
        onClose={() => setOpen(false)}
        hint={t.hint}
        subscriptions={subscriptions}
        loading={loading}
        busy={merging}
        vendorName={vendorName}
        onPick={target => void pick(target)}
      />
    </>
  );
}
