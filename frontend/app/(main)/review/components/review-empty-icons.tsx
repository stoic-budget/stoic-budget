import type React from 'react';
import {
  CalendarLineIcon,
  DuplicateLineIcon,
  InboxLineIcon,
  ReceiptLineIcon,
} from '@/app/components/ui/empty-state-icons';
import type { ReviewInboxKind } from '../lib/review-inbox-model';

/** One line icon per tab, from the set every empty state uses. */
export const EMPTY_ICONS: Record<ReviewInboxKind, React.ReactNode> = {
  transaction: <InboxLineIcon />,
  receipt: <ReceiptLineIcon />,
  duplicate: <DuplicateLineIcon />,
  subscription: <CalendarLineIcon />,
};
