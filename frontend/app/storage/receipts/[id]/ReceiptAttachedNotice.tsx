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
type ReceiptFigures = NonNullable<ReceiptRecord['parsedData']>;

const sameMoney = (a: number, b: number) => Math.abs(a - b) < 0.005;

/**
 * The row's money in the receipt's currency: its amount, or what it moved in a
 * foreign currency when that is the receipt's; null when neither is.
 */
function rowAmountIn(row: AttachedRow, currency: string): number | null {
  if (row.currency === currency) {
    return row.amount;
  }
  return row.amountForeignCurrency === currency ? row.amountForeign : null;
}

/**
 * Says, in place of the form's hint, that the receipt documents a transaction
 * already in the accounts (#1804): that row's figures count, and the receipt's
 * own, locked below, stay as read. Where they part (another amount, currency or
 * date, one part of a split, one of several charges) it says so in words.
 */
export function ReceiptAttachedNotice({
  row,
  receipt,
  categories,
}: {
  row: AttachedRow;
  receipt: ReceiptFigures | null;
  categories: ReceiptCategoryOption[];
}): React.JSX.Element {
  const t = useIntlayer('receiptDocumentPage');
  const { locale } = useLocale();
  const { workspaceCurrency } = useCurrencyDisplay();
  const payeeName = usePayeeName();
  const money = (value: number, currency: string) => formatMoney(value, currency, locale);
  const rowMoney = money(row.amount, row.currency);
  const muted = { fontSize: 13, color: 'var(--text-muted)' } as const;

  const ownCurrency = rowCurrency(receipt?.currency, workspaceCurrency);
  const ownAmount = typeof receipt?.amount === 'number' ? receipt.amount : null;
  const ownMoney = ownAmount === null ? null : money(ownAmount, ownCurrency);
  const comparable = rowAmountIn(row, ownCurrency);
  // A receipt split by its items covers the whole charge, not the part it is attached to.
  const coversSplit =
    row.splitTotal !== null &&
    ownAmount !== null &&
    row.currency === ownCurrency &&
    sameMoney(ownAmount, row.splitTotal);
  const amountDiffers =
    ownAmount !== null &&
    !row.paidInCharges &&
    !coversSplit &&
    (comparable === null || !sameMoney(ownAmount, comparable));
  const shownRow =
    comparable !== null && row.currency !== ownCurrency && row.amountForeign !== null
      ? money(row.amountForeign, ownCurrency)
      : rowMoney;
  const ownDay = receipt?.date?.slice(0, 10) ?? '';
  // Which way the money went, when the row and the receipt disagree (a refund on an expense).
  const typeLine =
    row.transactionType === (receipt?.transactionType || 'expense')
      ? null
      : row.transactionType === 'income'
        ? t.attachedRowMoneyIn.value
        : t.attachedRowMoneyOut.value;
  const categoryName = (id: string | null) => {
    const category = id ? categories.find(option => option.id === id) : null;
    return category ? getCategoryDisplayName(category, locale) : t.uncategorised.value;
  };
  // A receipt for the whole split charge is filed under every part's category.
  const filedUnder = (coversSplit && row.splitCategoryIds ? row.splitCategoryIds : [row.categoryId])
    .map(categoryName)
    .join(', ');

  return (
    <Box data-testid="receipt-attached-notice" sx={{ mt: 0.5, display: 'grid', gap: 0.5 }}>
      <Typography style={muted}>
        {fillTemplateNodes(
          t.attachedNotice.value
            .replace('{payee}', payeeName(row.counterpartyName))
            .replace('{date}', formatStoredDate(row.transactionDate)),
          { amount: rowMoney },
        )}
      </Typography>
      {row.splitTotal !== null ? (
        <Typography style={muted}>
          {fillTemplateNodes(t.attachedSplitPart.value, {
            total: money(row.splitTotal, row.currency),
          })}
        </Typography>
      ) : null}
      {row.paidInCharges && ownMoney ? (
        <Typography style={muted}>
          {fillTemplateNodes(
            t.attachedMultiCharge.value.replace('{count}', String(row.paidInCharges)),
            { receipt: ownMoney, row: rowMoney },
          )}
        </Typography>
      ) : null}
      {amountDiffers && ownMoney ? (
        <Typography style={muted} data-testid="receipt-attached-amount-differs">
          {fillTemplateNodes(t.attachedAmountDiffers.value, { receipt: ownMoney, row: shownRow })}
        </Typography>
      ) : null}
      {typeLine ? <Typography style={muted}>{typeLine}</Typography> : null}
      {ownDay && ownDay !== row.transactionDate ? (
        <Typography style={muted}>
          {t.attachedDateDiffers.value
            .replace('{receipt}', formatStoredDate(ownDay))
            .replace('{row}', formatStoredDate(row.transactionDate))}
        </Typography>
      ) : null}
      <Typography style={muted}>
        {(row.taxLocked ? t.attachedCategoryFiled : t.attachedCategory).value.replace(
          '{category}',
          filedUnder,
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
