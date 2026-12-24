'use client';

import { Box, Typography } from '@mui/material';
import Link from 'next/link';
import type React from 'react';
import type { ReceiptCategoryOption } from '@/app/components/receipts/receipt-types';
import { fillTemplateNodes } from '@/app/components/ui/private-amount';
import { useCurrencyDisplay } from '@/app/contexts/CurrencyDisplayContext';
import { useIntlayer, useLocale } from '@/app/i18n';
import type { ReceiptRecord } from '@/app/lib/api';
import { rowCurrency } from '@/app/lib/currency';
import { formatMoney } from '@/app/lib/format-money';
import { getCategoryDisplayName } from '@/app/lib/statement-categories';
import { usePayeeName } from '@/app/lib/use-payee-name';
import { formatStoredDate } from '@/app/lib/user-format-store';

type AttachedRow = NonNullable<ReceiptRecord['attachedRow']>;

/**
 * Says, in place of the form's hint, that the receipt documents a transaction
 * already in the accounts (#1804): that row's date and money count, so the form
 * shows them locked, and only a category picked here reaches it.
 */
export function ReceiptAttachedNotice({
  row,
  categories,
}: {
  row: AttachedRow;
  categories: ReceiptCategoryOption[];
}): React.JSX.Element {
  const t = useIntlayer('receiptDocumentPage');
  const { locale } = useLocale();
  const { workspaceCurrency } = useCurrencyDisplay();
  const payeeName = usePayeeName();
  const category = row.categoryId ? categories.find(option => option.id === row.categoryId) : null;
  const amount = formatMoney(row.amount, rowCurrency(row.currency, workspaceCurrency), locale);
  const muted = { fontSize: 13, color: 'var(--text-muted)' } as const;

  return (
    <Box data-testid="receipt-attached-notice" sx={{ mt: 0.5, display: 'grid', gap: 0.5 }}>
      <Typography style={muted}>
        {fillTemplateNodes(
          t.attachedNotice.value
            .replace('{payee}', payeeName(row.counterpartyName))
            .replace('{date}', formatStoredDate(row.transactionDate)),
          { amount },
        )}
      </Typography>
      <Typography style={muted}>
        {t.attachedCategory.value.replace(
          '{category}',
          category ? getCategoryDisplayName(category, locale) : t.uncategorised.value,
        )}{' '}
        {row.statementId ? (
          <Link href={`/statements/${row.statementId}/edit`} style={{ color: 'var(--link)' }}>
            {t.attachedOpenStatement}
          </Link>
        ) : null}
      </Typography>
    </Box>
  );
}
