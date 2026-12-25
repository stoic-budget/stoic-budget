import type React from 'react';
import { fillTemplateNodes, PrivateAmount } from '@/app/components/ui/private-amount';
import type { SubscriptionMonthStatus } from '@/app/lib/contracts';
import { roundToScale } from '@/app/lib/contracts/money/minor';
import { formatMoney } from '@/app/lib/format-money';

type Item = SubscriptionMonthStatus['items'][number];

/** The row's templates, each with one `{{amount}}`. */
export type RowLineTemplates = {
  /** "price $20.00" */
  price: string;
  /** "paid $6.00", on a row with charges still to come */
  paidPart: string;
  /** "without a payment: 4 × $5.00" */
  withoutPayment: string;
  /** "to come: 3 × $5.00" */
  toCome: string;
};

/**
 * What a subscription's row says beside its icon, after `lead` ("Paid", or the
 * next charge's date). The amount at the row's end is in the workspace
 * currency; this line names what it is made of (#1788):
 * - one payment and nothing else: "Paid", the payment in its own currency when
 *   that is not the workspace's ("Paid ₪50.00"), and the subscription's price
 *   today when the payment differs from it ("· price $20.00");
 * - payments beside charges without one (#1693) or still to come: each part,
 *   "Paid $6.00 · without a payment: 4 × $5.00".
 */
export function SubscriptionRowLine({
  item,
  lead,
  templates,
  workspaceCurrency,
  locale,
}: {
  item: Item;
  lead: string;
  templates: RowLineTemplates;
  workspaceCurrency: string | null;
  locale: string;
}): React.JSX.Element {
  const money = (amount: number, currency: string) => formatMoney(amount, currency, locale);
  const payments = item.payments ?? [];
  const charges = item.charges;
  const paidText = payments.map(payment => money(payment.amount, payment.currency)).join(' + ');
  const times = (count: number) =>
    charges ? `${count} × ${money(charges.price.amount, charges.price.currency)}` : '';
  const withoutPayment = charges?.withoutPayment ?? 0;
  const toCome = charges?.toCome ?? 0;
  const parts = [payments.length > 0, withoutPayment > 0, toCome > 0].filter(Boolean).length;
  const note = (template: string, amount: string) => (
    <>
      {' · '}
      {fillTemplateNodes(template, { amount })}
    </>
  );

  if (parts < 2) {
    // A row of one kind: its amount says it, bar a payment that is not the price.
    const foreign = payments.some(payment => payment.currency !== workspaceCurrency);
    const atPrice =
      !charges ||
      (payments.length === 1 &&
        payments[0].currency === charges.price.currency &&
        payments[0].amount ===
          roundToScale(charges.price.amount * charges.settled, charges.price.currency));
    // "price $20.00"; "price 2 × $20.00" when the payments settled two charges.
    const price =
      charges && charges.settled > 1
        ? times(charges.settled)
        : charges
          ? money(charges.price.amount, charges.price.currency)
          : '';
    return (
      <>
        {lead}
        {foreign && (
          <>
            {' '}
            <PrivateAmount>{paidText}</PrivateAmount>
          </>
        )}
        {payments.length > 0 && !atPrice && note(templates.price, price)}
      </>
    );
  }
  return (
    <>
      {lead}
      {payments.length > 0 &&
        (item.paid ? (
          <>
            {' '}
            <PrivateAmount>{paidText}</PrivateAmount>
          </>
        ) : (
          note(templates.paidPart, paidText)
        ))}
      {withoutPayment > 0 && note(templates.withoutPayment, times(withoutPayment))}
      {toCome > 0 && note(templates.toCome, times(toCome))}
    </>
  );
}
