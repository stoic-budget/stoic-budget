'use client';

import Link from '@mui/material/Link';
import NextLink from 'next/link';
import { fillTemplateNodes } from '@/app/components/ui/private-amount';
import { useIntlayer, useLocale } from '@/app/i18n';
import type { GoalPurchase } from '@/app/lib/contracts';
import { formatStoredDate } from '@/app/lib/user-format-store';
import { formatGoalMoney } from './goal-money';

/** "Bought for 480 · 12 Dec": what a goal marked done was spent on, linking to the latest row. */
export function PurchaseLine({ purchase, currency }: { purchase: GoalPurchase; currency: string }) {
  const t = useIntlayer('goalsPage');
  const { locale } = useLocale();

  return (
    <Link component={NextLink} href={purchaseHref(purchase)} underline="hover" color="inherit">
      {fillTemplateNodes(t.boughtFor.value, {
        amount: formatGoalMoney(purchase.amount, currency, locale),
        date: formatStoredDate(purchase.date),
      })}
    </Link>
  );
}

/** Its receipt, else its statement; with neither to open, the month it is in. */
function purchaseHref({ receiptId, statementId, date }: GoalPurchase): string {
  if (receiptId) return `/storage/receipts/${receiptId}`;
  if (statementId) return `/statements/${statementId}/edit`;
  return `/statements/transactions?month=${date.slice(0, 7)}`;
}
