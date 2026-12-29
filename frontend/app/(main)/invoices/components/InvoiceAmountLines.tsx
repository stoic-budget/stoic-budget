'use client';

import type React from 'react';
import {
  fillTemplateNodes,
  PRIVATE_CLASS,
  PrivateAmount,
} from '@/app/components/ui/private-amount';
import { useIntlayer } from '@/app/i18n';
import { amountScaleOf } from '@/app/lib/currency';
import { formatMoney } from '@/app/lib/format-money';

/** What came off an invoice, as the server reads it: paid, credited, still due, owed back. */
interface Settlement {
  amountPaid?: number | null;
  amountCredited?: number | null;
  amountDue?: number | null;
  amountOwedBack?: number | null;
  total?: number | string | null;
  status?: string | null;
}

const figures = (invoice: Settlement) => ({
  paid: Number(invoice.amountPaid ?? 0),
  credited: Number(invoice.amountCredited ?? 0),
  due: Number(invoice.amountDue ?? 0),
  owedBack: Number(invoice.amountOwedBack ?? 0),
});

function Line({
  label,
  amount,
  strong = false,
}: {
  label: string;
  amount: string;
  strong?: boolean;
}): React.ReactElement {
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        // Keeps a long label off its amount when the row sets the box's width.
        gap: 16,
        fontSize: 14,
        fontWeight: strong ? 500 : undefined,
      }}
    >
      <span>{label}</span>
      <span className={PRIVATE_CLASS} style={{ whiteSpace: 'nowrap' }}>
        {amount}
      </span>
    </div>
  );
}

/**
 * A paid invoice whose receivable was edited away from its total settles at another figure: the
 * difference, named neutrally on the owner's page only (the client's link asks for nothing and
 * promises nothing past a credit note). What is owed back already names its part.
 */
function SettlementGap({
  invoice,
  currency,
  money,
}: {
  invoice: Settlement;
  currency: string;
  money: (amount: number) => string;
}): React.ReactElement | null {
  const t = useIntlayer('invoicesPage');
  const { paid, credited, owedBack } = figures(invoice);
  // Only the part owed back does not already name. Past the total, owed back takes the whole
  // credit (or all of the gap), so the rest is what was received past the total; under it,
  // nothing is owed back and paid and credited together fell short.
  const rest = paid + credited - Number(invoice.total ?? 0) - owedBack;
  if (invoice.status !== 'paid' || Math.abs(rest) < 0.5 / 10 ** amountScaleOf(currency)) {
    return null;
  }
  const template =
    rest > 0
      ? t.detail.receivedOverTotal.value
      : credited > 0
        ? t.detail.settledUnderTotal.value
        : t.detail.receivedUnderTotal.value;
  return (
    <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
      {fillTemplateNodes(template, { amount: money(Math.abs(rest)) })}
    </div>
  );
}

/**
 * Under an invoice's totals: what credit notes took back, what was paid, and
 * what is still owed, so total − paid − credited is there to check (#1749).
 * Paid and credited past the total is a refund the client is owed, worded as
 * one, never a negative amount due; a paid invoice settled away from its
 * total says by how much. Nothing while nothing came off an unpaid one.
 */
export function InvoiceSettlementLines({
  invoice,
  currency,
  locale,
}: {
  invoice: Settlement;
  currency: string;
  locale: string;
}): React.ReactElement | null {
  const t = useIntlayer('invoicesPage');
  const { paid, credited, due, owedBack } = figures(invoice);
  // A paid invoice nothing came off (its receivable set to 0 by hand) still names the gap.
  const settledAtZero = invoice.status === 'paid' && Number(invoice.total ?? 0) > 0;
  if (paid <= 0 && credited <= 0 && !settledAtZero) {
    return null;
  }
  const money = (amount: number) => formatMoney(amount, currency, locale);
  return (
    <>
      {credited > 0 && <Line label={t.detail.amountCredited.value} amount={money(credited)} />}
      {paid > 0 && <Line label={t.detail.amountPaid.value} amount={money(paid)} />}
      {owedBack > 0 ? (
        <Line label={t.detail.amountOwedBack.value} amount={money(owedBack)} strong />
      ) : (
        <Line label={t.detail.amountDue.value} amount={money(due)} strong />
      )}
      <SettlementGap invoice={invoice} currency={currency} money={money} />
    </>
  );
}

/**
 * The lines under a total in the invoice list: what credit notes took off,
 * whenever they did (an invoice credited in full reads "Paid" otherwise),
 * then what is still owed once something came off, or what is owed back.
 */
export function InvoiceOwedNote({
  invoice,
  currency,
  locale,
}: {
  invoice: Settlement;
  currency: string;
  locale: string;
}): React.ReactElement | null {
  const t = useIntlayer('invoicesPage');
  const { paid, credited, due, owedBack } = figures(invoice);
  const [label, amount] =
    owedBack > 0
      ? [t.detail.amountOwedBack.value, owedBack]
      : (paid > 0 || credited > 0) && due > 0
        ? [t.detail.amountDue.value, due]
        : [null, 0];
  const note = (text: string, value: number) => (
    <div style={{ fontWeight: 400, fontSize: 13, color: 'var(--text-secondary)' }}>
      {text} <PrivateAmount>{formatMoney(value, currency, locale)}</PrivateAmount>
    </div>
  );
  return (
    <>
      {credited > 0 && note(t.detail.amountCredited.value, credited)}
      {label && note(label, amount)}
    </>
  );
}
