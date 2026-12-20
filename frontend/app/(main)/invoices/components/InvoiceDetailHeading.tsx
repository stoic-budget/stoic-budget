'use client';

import type React from 'react';
import { Breadcrumbs } from '@/app/components/ui/breadcrumbs';
import { useIntlayer } from '@/app/i18n';
import type { Invoice } from '@/app/lib/invoices-api';
import { invoiceTitle } from './invoices-format';

/** The invoice page's breadcrumb and heading: a new invoice, a draft, its number, or the section. */
export function InvoiceDetailHeading({
  isNew,
  invoice,
}: {
  isNew: boolean;
  invoice: Invoice | null;
}): React.ReactElement {
  const t = useIntlayer('invoicesPage');
  // A saved draft has no number yet, but it is no longer new (#1396); one that failed to load is neither.
  const title = isNew
    ? t.detail.newTitle.value
    : invoiceTitle(invoice, t.detail.draftTitle.value, t.title.value);
  return (
    <>
      <Breadcrumbs parent="/invoices" current={title} className="seneca-invoice-detail__crumbs" />
      <h1 style={{ fontSize: 22, fontWeight: 500 }}>{title}</h1>
    </>
  );
}
