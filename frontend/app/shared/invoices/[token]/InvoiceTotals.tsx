import { Box, Typography } from '@mui/material';
import { PRIVATE_CLASS } from '@/app/components/ui/private-amount';
import type { PublicInvoiceView } from '@/app/lib/contracts';
import { money } from './InvoiceLineRows';

type Status = PublicInvoiceView['status'];

const STATUS_LABEL: Record<Status, string> = {
  sent: 'statusSent',
  partially_paid: 'statusPartiallyPaid',
  paid: 'statusPaid',
  overdue: 'statusOverdue',
};

/** Colour only where something deviates: paid is good news, late a real overrun. */
const STATUS_TONE: Record<Status, string> = {
  sent: 'var(--text-muted)',
  partially_paid: 'var(--attention)',
  paid: 'var(--money-up)',
  overdue: 'var(--money-down)',
};

/** The invoice's status as text with a small dot, the same one the invoice page shows. */
export function InvoiceStatus({
  status,
  labels,
}: {
  status: Status;
  labels: Record<string, string>;
}) {
  return (
    <Box
      component="span"
      data-status={status}
      sx={{ mt: 1, display: 'inline-flex', alignItems: 'center', gap: 0.75, fontSize: 13 }}
    >
      <Box
        component="span"
        sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: STATUS_TONE[status] }}
      />
      {labels[STATUS_LABEL[status]]}
    </Box>
  );
}

function Row({
  label,
  amount,
  strong = false,
}: {
  label: string;
  amount: string;
  strong?: boolean;
}) {
  return (
    <Box
      sx={{
        display: 'flex',
        justifyContent: 'space-between',
        // Keeps a long label off its amount when the row is wider than the box.
        gap: 2,
        fontSize: strong ? 16 : 13,
        fontWeight: strong ? 500 : undefined,
        mt: strong ? 1 : 0.5,
      }}
    >
      <span>{label}</span>
      <Box component="span" className={PRIVATE_CLASS} sx={{ whiteSpace: 'nowrap' }}>
        {amount}
      </Box>
    </Box>
  );
}

/**
 * Subtotal, tax and total, then what was paid, what credit notes took back and
 * what is still owed: the figure a client acts on is the amount due, which
 * after a payment or a credit is not the total (#1750).
 */
export function InvoiceTotals({
  invoice,
  decimals,
}: {
  invoice: PublicInvoiceView;
  decimals: 0 | 2;
}) {
  const t = invoice.labels;
  const format = (amount: string) => money(amount, invoice.currency, decimals);
  const paid = Number(invoice.amountPaid) > 0;
  const credited = Number(invoice.amountCredited) > 0;
  const owedBack = Number(invoice.amountOwedBack) > 0;

  return (
    <Box sx={{ minWidth: 240 }}>
      <Row label={t.subtotal} amount={format(invoice.subtotal)} />
      <Row label={t.tax} amount={format(invoice.taxTotal)} />
      <Row label={t.total} amount={format(invoice.total)} strong />
      {invoice.pricesIncludeTax ? (
        <Typography sx={{ fontSize: 12, color: 'text.secondary', mt: 0.5 }}>
          {t.taxIncluded}
        </Typography>
      ) : null}
      {credited ? <Row label={t.amountCredited} amount={format(invoice.amountCredited)} /> : null}
      {paid ? <Row label={t.amountPaid} amount={format(invoice.amountPaid)} /> : null}
      {owedBack ? (
        // More came in than is owed: a refund to the client, worded as one.
        <Row label={t.amountOwedBack} amount={format(invoice.amountOwedBack)} strong />
      ) : paid || credited ? (
        <Row label={t.amountDue} amount={format(invoice.amountDue)} strong />
      ) : null}
    </Box>
  );
}
