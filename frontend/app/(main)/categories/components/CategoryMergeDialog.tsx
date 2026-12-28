'use client';

import { useState } from 'react';
import toast from 'react-hot-toast';
import ConfirmModal from '@/app/components/ConfirmModal';
import { Select } from '@/app/components/ui/select';
import { useIntlayer, useLocale } from '@/app/i18n';
import { getTranslatedApiError } from '@/app/lib/api-error';
import { getCategoryDisplayName } from '@/app/lib/statement-categories';
import type { Category } from '../category-labels';
import { useCategoryMergePreview, useMergeCategory } from '../hooks/useCategoryMerge';

type Props = {
  /** The category that would go away; null keeps the dialog closed. */
  source: Category | null;
  categories: readonly Category[];
  cancelText: string;
  onClose: () => void;
};

type BudgetChoice = 'keep' | 'add';

const muted = { margin: '8px 0 0', fontSize: 13, color: 'var(--text-muted)' } as const;

/** "Merge into…": which category stays, what moves, and which budget limit survives. */
export function CategoryMergeDialog({ source, categories, cancelText, onClose }: Props) {
  const t = useIntlayer('categoryMerge');
  const { locale } = useLocale();
  const [intoId, setIntoId] = useState('');
  const [budgets, setBudgets] = useState<BudgetChoice>('keep');
  const preview = useCategoryMergePreview(source?.id ?? null, intoId);
  const merge = useMergeCategory();
  const name = (category: Category): string => getCategoryDisplayName(category, locale);
  // Same kind, not itself; a category that has subcategories is not merged away here.
  const options = categories
    .filter(item => item.id !== source?.id && item.type === source?.type && item.isEnabled)
    .map(item => ({ value: item.id, label: name(item) }))
    .sort((a, b) => a.label.localeCompare(b.label, locale));
  const into = categories.find(item => item.id === intoId);
  const conflicts = preview.data?.conflicts ?? [];
  const canAdd = conflicts.every(conflict => conflict.canAdd);
  const close = (): void => {
    setIntoId('');
    setBudgets('keep');
    onClose();
  };
  const run = async (): Promise<void> => {
    if (!(source && into)) return;
    await merge
      .mutateAsync({ sourceId: source.id, intoId, budgets: conflicts.length ? budgets : undefined })
      .then(() => {
        toast.success(t.done.value);
        close();
      })
      .catch(error => toast.error(getTranslatedApiError(error, t.failed.value)));
  };

  return (
    <ConfirmModal
      isOpen={source !== null}
      onClose={close}
      onConfirm={() => void run()}
      manualClose
      title={t.title.value}
      confirmText={t.confirm.value}
      cancelText={cancelText}
      isDestructive
      isLoading={merge.isPending}
      isConfirmDisabled={!into || preview.isPending}
      message={
        source ? (
          <div>
            <p style={{ margin: 0 }}>
              {t.intro.value
                .replaceAll('{{from}}', name(source))
                .replaceAll('{{into}}', into ? name(into) : '…')}
            </p>
            <p style={{ ...muted, marginTop: 16 }}>{t.pick}</p>
            <Select
              fullWidth
              size="small"
              value={intoId}
              options={options}
              onChange={setIntoId}
              inputProps={{ 'aria-label': t.pick.value }}
            />
            {preview.data && (
              <p style={muted}>
                {t.moves.value
                  .replace('{{transactions}}', String(preview.data.transactions))
                  .replace('{{statements}}', String(preview.data.statements))
                  .replace('{{rules}}', String(preview.data.rules))
                  .replace('{{budgets}}', String(preview.data.budgets))
                  .replace('{{other}}', String(preview.data.other))}
              </p>
            )}
            {conflicts.length > 0 && into && (
              <fieldset style={{ margin: '16px 0 0', padding: 0, border: 0 }}>
                <legend style={{ fontSize: 13, color: 'var(--foreground)', padding: 0 }}>
                  {t.conflict}
                </legend>
                {(['keep', 'add'] as const).map(choice => (
                  <label
                    key={choice}
                    style={{
                      display: 'flex',
                      gap: 8,
                      marginTop: 8,
                      fontSize: 14,
                      opacity: choice === 'add' && !canAdd ? 0.5 : 1,
                    }}
                  >
                    <input
                      type="radio"
                      name="merge-budgets"
                      checked={budgets === choice}
                      disabled={choice === 'add' && !canAdd}
                      onChange={() => setBudgets(choice)}
                    />
                    {choice === 'keep' ? t.keep.value.replace('{{into}}', name(into)) : t.add}
                  </label>
                ))}
              </fieldset>
            )}
          </div>
        ) : null
      }
    />
  );
}
