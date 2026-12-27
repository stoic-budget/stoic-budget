'use client';

import type React from 'react';
import { fillTemplateNodes, PrivateAmount } from '@/app/components/ui/private-amount';
import { useIntlayer } from '@/app/i18n';
import type { Payable } from '@/app/lib/payables-api';
import { formatMoney, halfUnitOf, receivedOf, toNumber } from './payables-utils';

/**
 * A bill's amount in the list: what it asks for, under the column's own header. A second grey
 * line names what came in when that differs: a part payment, or a paid bill a credit note or an
 * edit lowered after its payments ("615 received"); an invoice credited in full says so (#1749).
 */
export function PayableAmount({
  payable,
  locale,
  paidLabel,
}: {
  payable: Payable;
  locale: string;
  /** "received" or "paid", after the figure: "400 received". */
  paidLabel: string;
}): React.JSX.Element {
  const t = useIntlayer('payableAmounts');
  const amount = toNumber(payable.amount);
  const received = receivedOf(payable);
  const settled = payable.status === 'paid' || payable.status === 'partially_paid';
  const differs =
    settled && received > 0 && Math.abs(received - amount) >= halfUnitOf(payable.currency);
  // Only the server knows credit notes took the invoice (a bill set to zero by hand claims none),
  // and money that came in is always named: the label never stands in for it.
  const creditedInFull = payable.creditedInFull === true && received === 0;
  // Only a receivable paid in full owes anything back: a part-paid row still asks for money. An
  // invoiced one owes back its invoice page's "Owed back to the client", sent by the server (an
  // edit to the receivable promises nothing back by itself); any other, what came in past what
  // it now asks.
  const owedBack =
    payable.direction === 'receivable' && payable.status === 'paid'
      ? (payable.invoiceOwedBack ?? Math.max(received - amount, 0))
      : 0;
  const namesOwedBack = owedBack >= halfUnitOf(payable.currency);
  return (
    <>
      <PrivateAmount>{formatMoney(payable.amount, payable.currency, locale)}</PrivateAmount>
      {(differs || namesOwedBack) && (
        <span className="seneca-payable-list__amount-note">
          <PrivateAmount>{formatMoney(received, payable.currency, locale)}</PrivateAmount>{' '}
          {paidLabel}
          {namesOwedBack && (
            <>
              {' · '}
              {fillTemplateNodes(t.owedBackOnRow.value, {
                amount: formatMoney(owedBack, payable.currency, locale),
              })}
            </>
          )}
        </span>
      )}
      {creditedInFull && (
        <span className="seneca-payable-list__amount-note">{t.creditedInFull.value}</span>
      )}
    </>
  );
}
