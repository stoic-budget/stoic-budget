'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Typography from '@mui/material/Typography';
import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { CategoryPickerField } from '@/app/components/categories/CategoryPickerField';
import { PRIVATE_CLASS, PrivateAmount } from '@/app/components/ui/private-amount';
import { useIntlayer, useLocale } from '@/app/i18n';
import apiClient, {
  type ReceiptRecord,
  type ReceiptSplitSuggestion,
  receiptsApi,
} from '@/app/lib/api';
import { formatMoney } from '@/app/lib/format-money';
import { invalidateFinancialData } from '@/app/lib/invalidate-document-lists';
import { getCategoryDisplayName } from '@/app/lib/statement-categories';
import { usePayeeName } from '@/app/lib/use-payee-name';
import { tokens } from '@/lib/theme-tokens';
import { previewParts } from './helpers/receipt-split-groups';
import { useReceiptMatchCandidates } from './hooks/useReceiptMatchCandidates';
import { ReceiptRowPicker } from './ReceiptRowPicker';
import type { ReceiptCategoryOption } from './receipt-types';

interface Props {
  receipt: ReceiptRecord;
  /** The workspace's categories, for moving a line to another one before the split. */
  categories: ReceiptCategoryOption[];
  saving: boolean;
  /** Approves through the page's own flow (autosave, then approve) with the given target. */
  onApprove: (options: { transactionId?: string | null }) => Promise<void>;
  /** Reloads the receipt after a split. */
  onChanged: () => Promise<void>;
}

/**
 * The bank row a parsed receipt documents, with the two ways to approve it,
 * and — once attached — the split of that row by line items: a preview where
 * each line's category can be changed before anything is booked, and an undo.
 */
export function ReceiptTransactionMatch({
  receipt,
  categories,
  saving,
  onApprove,
  onChanged,
}: Props) {
  const t = useIntlayer('receiptDocumentPage');
  const payeeName = usePayeeName();
  const { locale: appLocale } = useLocale();
  const [suggestion, setSuggestion] = useState<ReceiptSplitSuggestion | null>(null);
  // The suggestion's lines as the user corrects them.
  const [items, setItems] = useState<ReceiptSplitSuggestion['items']>([]);
  // Split already: as the receipt says, or as just applied or undone here.
  const [split, setSplit] = useState(Boolean(receipt.transactionSplit));
  useEffect(() => {
    setSplit(Boolean(receipt.transactionSplit));
  }, [receipt.transactionSplit]);
  const [busy, setBusy] = useState(false);
  const approved = receipt.status === 'approved' && Boolean(receipt.transactionId);
  const parsed = receipt.parsedData;
  const stored = receipt.metadata?.transactionMatch ?? null;
  // A corrected amount, date or payee asks the server again.
  const refreshKey = [
    stored?.computedAt,
    parsed?.amount,
    parsed?.currency,
    parsed?.date,
    parsed?.vendor,
  ].join('|');
  const nearby = useReceiptMatchCandidates(receipt.id, !approved, refreshKey);
  // The server re-runs the suggestion on that read: a bank row imported since may match now.
  const match = stored ?? nearby.suggestion;
  const candidates = match
    ? nearby.candidates.filter(row => match.transactionIds.includes(row.id))
    : [];
  const lineItems = (parsed?.lineItems ?? []).filter(item => item.amount > 0);
  const locale = typeof navigator === 'undefined' ? 'en' : navigator.language;

  const parts = useMemo(() => previewParts(items, suggestion), [items, suggestion]);
  const categoryName = (id: string | null): string => {
    const category = id ? categories.find(option => option.id === id) : undefined;
    return category ? getCategoryDisplayName(category, appLocale) : t.uncategorised.value;
  };

  const loadSplit = useCallback(async () => {
    setBusy(true);
    await receiptsApi
      .splitSuggestion(receipt.id)
      .then(next => {
        if (next.alreadySplit) {
          setSplit(true);
          return;
        }
        setSuggestion(next);
        // A line the suggestion left open goes where the split would put it anyway.
        setItems(
          next.items.map(item => ({
            ...item,
            categoryId: item.categoryId ?? next.fallbackCategoryId,
          })),
        );
      })
      .catch(() => toast.error(t.splitFailed.value));
    setBusy(false);
  }, [receipt.id, t.splitFailed.value]);

  const applySplit = useCallback(async () => {
    setBusy(true);
    await receiptsApi
      .splitByLineItems(receipt.id, items)
      .then(async () => {
        toast.success(t.splitDone.value);
        setSuggestion(null);
        setSplit(true);
        invalidateFinancialData();
        await onChanged();
      })
      .catch(() => toast.error(t.splitFailed.value));
    setBusy(false);
  }, [receipt.id, items, onChanged, t.splitDone.value, t.splitFailed.value]);

  const undoSplit = useCallback(async () => {
    if (!receipt.transactionId) return;
    setBusy(true);
    await apiClient
      .post(`/transactions/${receipt.transactionId}/unsplit`)
      .then(async () => {
        toast.success(t.splitUndone.value);
        setSplit(false);
        invalidateFinancialData();
        await onChanged();
      })
      .catch(() => toast.error(t.splitFailed.value));
    setBusy(false);
  }, [receipt.transactionId, onChanged, t.splitUndone.value, t.splitFailed.value]);

  if (!(approved || match)) {
    // Without an amount and a date the server looks for nothing: there is nothing to say.
    const total = Number(parsed?.amount);
    if (!(nearby.loaded && total > 0 && parsed?.date)) return null;
    return (
      <ReceiptRowPicker
        total={{ amount: total, currency: parsed?.currency }}
        candidates={nearby.candidates}
        saving={saving}
        onPick={transactionId => void onApprove({ transactionId })}
      />
    );
  }
  if (approved && lineItems.length < 2) return null;

  return (
    <Box
      data-testid="receipt-transaction-match"
      sx={{
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: tokens.radius.md,
        p: 2,
        display: 'grid',
        gap: 1,
      }}
    >
      {!approved && match && (
        <>
          <Typography variant="subtitle2">
            {match.kind === 'multi' ? t.matchMulti.value : t.matchTitle.value}
          </Typography>
          <Typography
            variant="caption"
            sx={{
              color: 'text.secondary',
            }}
          >
            {t.matchHelp.value}
          </Typography>
          {candidates.map(row => (
            <Typography key={row.id} variant="body2">
              {row.transactionDate.slice(0, 10)} · {payeeName(row.counterpartyName)} ·{' '}
              <PrivateAmount>{formatMoney(row.amount, row.currency, locale)}</PrivateAmount>
            </Typography>
          ))}
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <Button
              size="small"
              variant="contained"
              disabled={saving}
              // The row on screen, not whatever the suggestion says by the time of the click.
              onClick={() =>
                void onApprove(candidates[0] ? { transactionId: candidates[0].id } : {})
              }
            >
              {t.approveAttach.value}
            </Button>
            <Button
              size="small"
              variant="outlined"
              disabled={saving}
              onClick={() => void onApprove({ transactionId: null })}
            >
              {t.approveNew.value}
            </Button>
          </Box>
        </>
      )}

      {approved &&
        (split ? (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
              }}
            >
              {t.splitAlready.value}
            </Typography>
            <Button
              size="small"
              variant="outlined"
              disabled={busy}
              onClick={() => void undoSplit()}
            >
              {t.splitUndo.value}
            </Button>
          </Box>
        ) : suggestion ? (
          <>
            <Typography variant="subtitle2">{t.splitPreview.value}</Typography>
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
              }}
            >
              {t.splitReviewHint.value}
            </Typography>
            <Box sx={{ display: 'grid', gap: 0.75 }}>
              {items.map((item, index) => (
                <Box
                  key={`${index}-${item.description}`}
                  sx={{
                    display: 'grid',
                    gridTemplateColumns: { xs: '1fr', sm: 'minmax(0,1fr) auto 220px' },
                    alignItems: 'center',
                    gap: 1,
                  }}
                >
                  <Typography variant="body2" noWrap title={item.description}>
                    {item.description}
                  </Typography>
                  <Typography
                    variant="body2"
                    className={PRIVATE_CLASS}
                    sx={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    {/* A line is the receipt's figure, in the receipt's currency; the parts are the bank row's. */}
                    {formatMoney(item.amount, parsed?.currency || suggestion.currency, locale)}
                  </Typography>
                  <CategoryPickerField
                    size="small"
                    ariaLabel={t.splitItemCategory.value.replace('{item}', item.description)}
                    value={item.categoryId ?? ''}
                    categories={categories}
                    onChange={categoryId =>
                      setItems(current =>
                        current.map((line, lineIndex) =>
                          lineIndex === index ? { ...line, categoryId: categoryId || null } : line,
                        ),
                      )
                    }
                    placeholder={t.uncategorised.value}
                    clearLabel={t.uncategorised.value}
                  />
                </Box>
              ))}
            </Box>
            <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
              {parts.map(part => (
                <Chip
                  key={part.categoryId ?? 'none'}
                  size="small"
                  label={
                    <>
                      {categoryName(part.categoryId)}:{' '}
                      <PrivateAmount>
                        {formatMoney(part.amount, suggestion.currency, locale)}
                      </PrivateAmount>
                    </>
                  }
                  title={part.items.join(', ')}
                />
              ))}
            </Box>
            {parts.length >= 2 ? (
              <Button
                size="small"
                variant="contained"
                disabled={busy}
                onClick={() => void applySplit()}
              >
                {t.splitApply.value}
              </Button>
            ) : (
              <Typography
                variant="caption"
                sx={{
                  color: 'text.secondary',
                }}
              >
                {t.splitOneCategory.value}
              </Typography>
            )}
          </>
        ) : (
          <Button size="small" variant="outlined" disabled={busy} onClick={() => void loadSplit()}>
            {t.splitByItems.value}
          </Button>
        ))}
    </Box>
  );
}
