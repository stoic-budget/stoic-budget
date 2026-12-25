'use client';

import { Alert, Box, Container, Divider, Paper, Typography } from '@mui/material';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useIntlayer } from '@/app/i18n';
import { getApiErrorMessage } from '@/app/lib/api-error';
import type { PublicInvoiceView } from '@/app/lib/contracts';
import { pricingDecimalsOf } from '@/app/lib/contracts/money/pricing';
import { apiQueryDecoded } from '@/app/lib/query-fn-schema';
import { InvoiceLineRows } from './InvoiceLineRows';
import { InvoiceStatus, InvoiceTotals } from './InvoiceTotals';

/** Multi-line text as lines, with the empty ones dropped. */
function Lines({ text }: { text: string | null | undefined }) {
  if (!text?.trim()) {
    return null;
  }
  return (
    <>
      {text
        .split('\n')
        .filter(line => line.trim())
        .map(line => (
          <Typography key={line} sx={{ fontSize: 13, color: 'text.secondary' }}>
            {line.trim()}
          </Typography>
        ))}
    </>
  );
}

function Field({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value?.trim()) {
    return null;
  }
  return (
    <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>
      {label}: {value.trim()}
    </Typography>
  );
}

/**
 * The invoice as its client sees it, behind the link in the email.
 *
 * Outside authentication: the token in the url is the only credential, and the
 * server sends a read-only view. The labels come from the server too, already
 * in the client's language — the page deliberately keeps no invoice wording of
 * its own, so the page and the PDF cannot word the same thing differently. Its
 * dictionary holds only the not-found message, shown when there are no labels.
 */
export default function SharedInvoicePage() {
  const { token } = useParams<{ token: string }>();
  const { notFound } = useIntlayer('sharedInvoicePage');

  const [invoice, setInvoice] = useState<PublicInvoiceView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    apiQueryDecoded({ url: `/public/invoices/${token}`, contract: 'PublicInvoiceView' })
      .then(view => {
        if (!cancelled) {
          setInvoice(view);
        }
      })
      .catch(reason => {
        if (!cancelled) {
          setError(getApiErrorMessage(reason, notFound.value));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token, notFound]);

  if (loading) {
    return (
      <Container maxWidth="md" sx={{ py: 6 }}>
        <Typography sx={{ color: 'text.secondary' }}>…</Typography>
      </Container>
    );
  }

  if (error || !invoice) {
    return (
      <Container maxWidth="md" sx={{ py: 6 }}>
        <Alert severity="error">{error ?? notFound}</Alert>
      </Container>
    );
  }
  const decimals = pricingDecimalsOf(invoice.currency, invoice.pricingVersion ?? 1);

  const t = invoice.labels;

  return (
    <Container maxWidth="md" sx={{ py: { xs: 3, sm: 6 } }}>
      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 4 }, borderRadius: 3 }}>
        <Box
          sx={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 2,
            alignItems: 'flex-start',
            justifyContent: 'space-between',
          }}
        >
          <Box>
            <Typography component="h1" sx={{ fontSize: 26, fontWeight: 500 }}>
              {t.invoice}
            </Typography>
            <Typography sx={{ color: 'text.secondary' }}>{invoice.number}</Typography>
            <InvoiceStatus status={invoice.status} labels={t} />
          </Box>
          {invoice.issuer.logoUrl ? (
            <Box
              component="img"
              src={invoice.issuer.logoUrl}
              alt={invoice.issuer.legalName ?? ''}
              sx={{ height: 56, maxWidth: 180, objectFit: 'contain' }}
            />
          ) : null}
        </Box>

        <Box
          sx={{
            mt: 3,
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, minmax(0, 1fr))' },
            gap: 2,
          }}
        >
          <Box>
            <Typography sx={{ fontSize: 11, fontWeight: 500, color: 'text.secondary' }}>
              {t.issuer}
            </Typography>
            <Typography sx={{ fontSize: 14, fontWeight: 500 }}>
              {invoice.issuer.legalName}
            </Typography>
            <Lines text={invoice.issuer.addressLines} />
            <Field label={t.registrationId} value={invoice.issuer.registrationId} />
            <Field label={t.taxId} value={invoice.issuer.taxId} />
            <Lines text={invoice.issuer.email} />
            <Lines text={invoice.issuer.phone} />
            <Lines text={invoice.issuer.website} />
          </Box>
          <Box>
            <Typography sx={{ fontSize: 11, fontWeight: 500, color: 'text.secondary' }}>
              {t.billTo}
            </Typography>
            <Typography sx={{ fontSize: 14, fontWeight: 500 }}>{invoice.billedTo.name}</Typography>
            <Lines text={invoice.billedTo.addressLines} />
            <Field label={t.taxId} value={invoice.billedTo.taxId} />
          </Box>
          <Box>
            <Field label={t.issueDate} value={invoice.issueDate} />
            <Field label={t.dueDate} value={invoice.dueDate} />
          </Box>
        </Box>

        <Divider sx={{ my: 3 }} />

        <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse' }}>
          <Box component="thead">
            <Box component="tr">
              {[t.description, t.quantity, t.unitPrice, t.taxRate, t.amount].map(
                (header, index) => (
                  <Box
                    key={header}
                    component="th"
                    sx={{
                      textAlign: index === 0 ? 'left' : 'right',
                      fontSize: 11,
                      color: 'text.secondary',
                      pb: 1,
                    }}
                  >
                    {header}
                  </Box>
                ),
              )}
            </Box>
          </Box>
          <InvoiceLineRows
            lines={invoice.lines}
            currency={invoice.currency}
            decimals={decimals}
            labels={t}
          />
        </Box>

        <Box sx={{ mt: 2, display: 'flex', justifyContent: 'flex-end' }}>
          <InvoiceTotals invoice={invoice} decimals={decimals} />
        </Box>

        {invoice.issuer.bankAccount ||
        invoice.issuer.bankName ||
        invoice.issuer.paymentInstructions ? (
          <Box sx={{ mt: 4 }}>
            <Typography sx={{ fontSize: 11, fontWeight: 500, color: 'text.secondary' }}>
              {t.paymentDetails}
            </Typography>
            <Field label={t.bank} value={invoice.issuer.bankName} />
            <Field label={t.bankAccount} value={invoice.issuer.bankAccount} />
            <Field label={t.bankCode} value={invoice.issuer.bankCode} />
            <Lines text={invoice.issuer.paymentInstructions} />
          </Box>
        ) : null}

        {invoice.notes?.trim() ? (
          <Box sx={{ mt: 3 }}>
            <Typography sx={{ fontSize: 11, fontWeight: 500, color: 'text.secondary' }}>
              {t.notes}
            </Typography>
            <Lines text={invoice.notes} />
          </Box>
        ) : null}

        <Box sx={{ mt: 4, display: 'flex', gap: 2, alignItems: 'center' }}>
          <Typography
            component="a"
            href={`/api/v1/public/invoices/${token}/pdf`}
            sx={{ fontSize: 14, fontWeight: 500 }}
          >
            {t.download}
          </Typography>
        </Box>

        {invoice.issuer.invoiceFooter?.trim() ? (
          <Typography sx={{ mt: 4, fontSize: 12, color: 'text.secondary', textAlign: 'center' }}>
            {invoice.issuer.invoiceFooter.trim()}
          </Typography>
        ) : null}
      </Paper>
    </Container>
  );
}
