'use client';

import { SetRateLink } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import { Pencil, Trash2 } from '@/app/components/icons';
import { Button } from '@/app/components/ui/button';
import { ModalFooter, ModalShell } from '@/app/components/ui/modal-shell';
import { PRIVATE_CLASS } from '@/app/components/ui/private-amount';
import { formatStoredDate } from '@/app/lib/user-format-store';
import type { SummaryInput, SummaryItem } from '../hooks/useTableSummaries';
import { type ConvertedLabels, convertedNote } from '../utils/convertedNote';
import { formatCellNumber } from '../utils/numberFormat';
import type { CustomTableColumn } from '../utils/types';
import { FormulaEditor, type FormulaEditorLabels } from './FormulaEditor';

export interface SummariesLabels extends FormulaEditorLabels, Partial<ConvertedLabels> {
  title: string;
  add: string;
  edit: string;
  remove: string;
  name: string;
  namePlaceholder: string;
  save: string;
  cancel: string;
  loadFailed: string;
  saveFailed: string;
}

interface SummariesBarProps {
  tableId: string | null;
  columns: CustomTableColumn[];
  items: SummaryItem[];
  saving: boolean;
  onUpsert: (input: SummaryInput) => Promise<boolean>;
  onRemove: (id: string) => Promise<boolean>;
  /** The open editor; the page owns it so the toolbar menu can start a new summary. */
  draft: SummaryDraft | null;
  onDraftChange: (draft: SummaryDraft | null) => void;
  labels: SummariesLabels;
}

const formatValue = (item: SummaryItem): string => {
  if (item.error) {
    return item.error;
  }
  const { value } = item;
  if (value === null || value === undefined) {
    return '—';
  }
  if (typeof value === 'number') {
    return formatCellNumber(value, { precision: 2, currency: item.currency });
  }
  if (typeof value === 'boolean') {
    return value ? 'TRUE' : 'FALSE';
  }
  if (item.resultType === 'date' && !Number.isNaN(new Date(value).getTime())) {
    return formatStoredDate(new Date(value));
  }
  return value;
};

export type SummaryDraft = { id?: string; title: string; expression: string };

/**
 * Formulas over the whole table, shown under the grid and edited in a small
 * dialog. Nothing is drawn until the first summary exists; it is added from
 * the toolbar's "···" menu.
 */
export function SummariesBar({
  tableId,
  columns,
  items,
  saving,
  onUpsert,
  onRemove,
  draft,
  onDraftChange: setDraft,
  labels,
}: SummariesBarProps) {
  const canSave = Boolean(draft?.title.trim() && draft?.expression.trim());

  const submit = async () => {
    if (!(draft && canSave)) {
      return;
    }
    const ok = await onUpsert({
      id: draft.id,
      title: draft.title.trim(),
      expression: draft.expression.trim(),
    });
    if (ok) {
      setDraft(null);
    }
  };

  const editor = (
    <ModalShell
      isOpen={draft !== null}
      onClose={() => setDraft(null)}
      size="md"
      title={draft?.id ? labels.edit : labels.add}
      footer={
        <ModalFooter
          onCancel={() => setDraft(null)}
          onConfirm={() => void submit()}
          cancelText={labels.cancel}
          confirmText={labels.save}
          isConfirmLoading={saving}
          isConfirmDisabled={!canSave}
        />
      }
    >
      {draft ? (
        <form
          className="seneca-ct__form"
          onSubmit={event => {
            event.preventDefault();
            void submit();
          }}
        >
          <label className="seneca-ct__field seneca-ct__field--wide">
            <span className="seneca-ct__label">{labels.name}</span>
            <input
              className="seneca-ct__input"
              value={draft.title}
              placeholder={labels.namePlaceholder}
              onChange={event => setDraft({ ...draft, title: event.target.value })}
            />
          </label>
          <FormulaEditor
            tableId={tableId}
            columnKey={null}
            columns={columns}
            scope="table"
            value={draft.expression}
            onChange={expression => setDraft({ ...draft, expression })}
            labels={labels}
          />
        </form>
      ) : null}
    </ModalShell>
  );

  if (!items.length) {
    return editor;
  }

  return (
    <section className="seneca-ct__summaries" aria-label={labels.title}>
      <h3 className="seneca-ct__section-title">{labels.title}</h3>
      <ul className="seneca-ct__summary-list">
        {items.map(item => (
          <li
            key={item.id}
            className={`seneca-ct__summary${item.error ? ' seneca-ct__summary--error' : ''}`}
          >
            <span className="seneca-ct__summary-title">{item.title}</span>
            <span
              className={`seneca-ct__summary-value${
                !item.error && typeof item.value === 'number' ? ` ${PRIVATE_CLASS}` : ''
              }`}
              title={item.expression}
            >
              {formatValue(item)}
            </span>
            {/* Over money in several currencies: converted at today's rate (#648). */}
            {item.convertedAtTodayRate && labels.atTodayRate && labels.noRateFor ? (
              <span className="seneca-ct__converted-note">
                {convertedNote(
                  { atTodayRate: labels.atTodayRate, noRateFor: labels.noRateFor },
                  item.missingRates,
                )}
              </span>
            ) : item.missingRates?.length && item.value == null && labels.noRateFor ? (
              <span className="seneca-ct__converted-note">
                {labels.noRateFor.replace('{{codes}}', item.missingRates.join(', '))}
              </span>
            ) : null}
            {item.missingRates?.length ? <SetRateLink gaps={item.missing} /> : null}
            <span className="seneca-ct__summary-actions">
              <Button
                variant="ghost"
                size="icon"
                type="button"
                aria-label={`${labels.edit}: ${item.title}`}
                onClick={() =>
                  setDraft({ id: item.id, title: item.title, expression: item.expression })
                }
              >
                <Pencil size={14} aria-hidden />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                type="button"
                aria-label={`${labels.remove}: ${item.title}`}
                disabled={saving}
                onClick={() => void onRemove(item.id)}
              >
                <Trash2 size={14} aria-hidden />
              </Button>
            </span>
          </li>
        ))}
      </ul>
      {editor}
    </section>
  );
}
