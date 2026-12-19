'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import { type MutableRefObject, type RefObject, useEffect } from 'react';
import { CategoryPickerField } from '@/app/components/categories/CategoryPickerField';
import { Checkbox } from '@/app/components/ui/checkbox';
import { useIntlayer } from '@/app/i18n';
import { useAlwaysFile } from '../hooks/useAlwaysFile';
import type { UseReviewInboxResult } from '../hooks/useReviewInbox';
import {
  fill,
  type ReviewInboxItem,
  type ReviewTransactionItem,
  targetIds,
} from '../lib/review-inbox-model';

interface Props {
  state: UseReviewInboxResult;
  /** The rows in the order shown: the cursor counts in it. */
  orderedItems: ReviewInboxItem[];
  categoryId: string;
  setCategoryId: (id: string) => void;
  categorySelectRef: RefObject<HTMLDivElement | null>;
  /** What the `a` key runs while the box is ticked, so the shortcut saves the rule too. */
  approveKeyRef: MutableRefObject<(() => void) | null>;
}

/** The rows tab's bulk bar: pick a category, approve, optionally remember the payee. */
export function ReviewBulkBar({
  state,
  orderedItems,
  categoryId,
  setCategoryId,
  categorySelectRef,
  approveKeyRef,
}: Props): React.JSX.Element {
  const t = useIntlayer('reviewInbox');
  const tFile = useIntlayer('reviewAlwaysFile');
  const { categories, selected, cursor, busy, approve } = state;
  const targets = targetIds(selected, orderedItems, cursor);
  const rows = orderedItems.filter(
    (item): item is ReviewTransactionItem =>
      item.kind === 'transaction' && targets.includes(item.id),
  );
  const categoryName = categories.find(category => category.id === categoryId)?.name ?? '';
  const always = useAlwaysFile({
    rows,
    categoryId,
    categoryName,
    failedText: tFile.ruleFailed.value,
    approve,
  });
  useEffect(() => {
    approveKeyRef.current = always.checked ? () => void always.approveWithRule() : null;
    return () => {
      approveKeyRef.current = null;
    };
  });
  const nothing = selected.size === 0 && cursor < 0;

  return (
    <Box
      data-testid="review-bulk-bar"
      sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}
    >
      <Box ref={categorySelectRef} sx={{ minWidth: 220 }}>
        <CategoryPickerField
          id="review-category"
          size="small"
          ariaLabel={t.categoryPlaceholder.value}
          value={categoryId}
          categories={categories}
          onChange={setCategoryId}
          placeholder={t.categoryPlaceholder.value}
        />
      </Box>
      {/* Outlined like "Approve as is" until a category is picked; then the page's one filled button. */}
      <Button
        variant={categoryId ? 'contained' : 'outlined'}
        disabled={busy || always.saving || !categoryId || nothing}
        onClick={() => void always.approveWithRule()}
      >
        {t.approveWithCategory.value}
      </Button>
      <Button
        variant="outlined"
        disabled={busy || nothing}
        onClick={() => void approve(undefined, targetIds(selected, orderedItems, cursor))}
      >
        {t.approveAsIs.value}
      </Button>
      {always.target && (
        <Checkbox
          checked={always.checked}
          onCheckedChange={always.setChecked}
          label={fill(tFile.checkbox.value, {
            payee: always.target.counterparty,
            category: categoryName,
          })}
        />
      )}
    </Box>
  );
}
