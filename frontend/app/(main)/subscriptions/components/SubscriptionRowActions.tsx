import { IconButton } from '@mui/material';
import type React from 'react';
import { Pencil, Trash2 } from '@/app/components/icons';
import { useIntlayer } from '@/app/i18n';

/** The edit and delete buttons at the end of a row of the subscriptions table. */
export function SubscriptionRowActions({
  onEdit,
  onDelete,
}: {
  onEdit: () => void;
  onDelete: () => void;
}): React.JSX.Element {
  const t = useIntlayer('subscriptionsPage');
  const ui = useIntlayer('uiShell');
  return (
    <>
      <IconButton size="small" aria-label={t.editSubscription.value} onClick={onEdit}>
        <Pencil size={16} />
      </IconButton>
      <IconButton size="small" color="error" aria-label={ui.deleteItem.value} onClick={onDelete}>
        <Trash2 size={16} />
      </IconButton>
    </>
  );
}
