import type React from 'react';
import { fillTemplateNodes, PrivateAmount } from '@/app/components/ui/private-amount';
import type { SubscriptionMonthStatus } from '@/app/lib/contracts';
import { formatMoney } from '@/app/lib/format-money';

type Item = SubscriptionMonthStatus['items'][number];

/**
 * "Paid", then what the payments were when one went out in another currency
 * than the workspace's ("Paid ₪50.00"), then the subscription's price when the
 * payments differ from it ("· planned $20.00"). The amount at the row's end
 * stays in the workspace currency, so each figure names its own (#1788).
 */
export function SubscriptionPaidLine({
  item,
  paidLabel,
  plannedTemplate,
  workspaceCurrency,
  locale,
}: {
  item: Item;
  paidLabel: string;
  plannedTemplate: string;
  workspaceCurrency: string | null;
  locale: string;
}): React.JSX.Element {
  const payments = item.payments ?? [];
  const foreign = payments.some(payment => payment.currency !== workspaceCurrency);
  return (
    <>
      {paidLabel}
      {foreign && (
        <>
          {' '}
          <PrivateAmount>
            {payments
              .map(payment => formatMoney(payment.amount, payment.currency, locale))
              .join(' + ')}
          </PrivateAmount>
        </>
      )}
      {item.planned && (
        <>
          {' · '}
          {fillTemplateNodes(plannedTemplate, {
            amount: formatMoney(item.planned.amount, item.planned.currency, locale),
          })}
        </>
      )}
    </>
  );
}
