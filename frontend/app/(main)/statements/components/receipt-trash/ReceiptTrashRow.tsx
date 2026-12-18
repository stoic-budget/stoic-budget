'use client';

import { FileText, RotateCcw, Trash2 } from '@/app/components/icons';
import { Checkbox } from '@/app/components/ui/checkbox';
import type { ReceiptTrashPage } from '@/app/lib/contracts';

export type ReceiptTrashRowModel = ReceiptTrashPage['receipts'][number];

type Props = {
  receipt: ReceiptTrashRowModel;
  selected: boolean;
  onToggleSelect: () => void;
  onRestore: () => void;
  onDelete: () => void;
  /** Already formatted for the viewer's locale. */
  amountLabel: string;
  dateLabel: string;
  deletedAtLabel: string;
  purgesAtLabel: string;
  deletedAtCaption: string;
  purgesAtCaption: string;
  typeLabel: string;
  restoreLabel: string;
  deleteLabel: string;
  expenseHint: string;
};

/** One receipt in the trash, in the shape of a statement's row there. */
export function ReceiptTrashRow({
  receipt,
  selected,
  onToggleSelect,
  onRestore,
  onDelete,
  amountLabel,
  dateLabel,
  deletedAtLabel,
  purgesAtLabel,
  deletedAtCaption,
  purgesAtCaption,
  typeLabel,
  restoreLabel,
  deleteLabel,
  expenseHint,
}: Props) {
  const name = receipt.vendor || receipt.subject;
  const detail = [amountLabel, dateLabel].filter(Boolean).join(' · ');
  return (
    <div className="seneca-trash-item" data-testid="receipt-trash-row">
      <div className="seneca-trash-item__inner">
        <div className="seneca-trash-item__type-col">
          <Checkbox
            checked={selected}
            onCheckedChange={onToggleSelect}
            style={{ height: 16, width: 16 }}
            aria-label={name}
          />
          <div className="seneca-trash-item__type-label">
            <FileText size={16} color="var(--muted-foreground)" />
            <span>{typeLabel}</span>
          </div>
        </div>

        <div className="seneca-trash-item__dates-col">
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span className="seneca-trash-item__date-label">{deletedAtCaption}</span>
            <span style={{ fontVariantNumeric: 'tabular-nums' }}>{deletedAtLabel}</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span className="seneca-trash-item__date-label">{purgesAtCaption}</span>
            <span style={{ fontVariantNumeric: 'tabular-nums' }}>{purgesAtLabel}</span>
          </div>
        </div>

        <div className="seneca-trash-item__file-col">
          <div style={{ minWidth: 0 }}>
            <p className="seneca-receipt-trash__name">{name}</p>
            {detail ? <p className="seneca-receipt-trash__detail">{detail}</p> : null}
            {receipt.hadExpense ? (
              <p className="seneca-receipt-trash__detail seneca-receipt-trash__hint">
                {expenseHint}
              </p>
            ) : null}
          </div>
        </div>

        <div className="seneca-trash-item__actions">
          <button
            type="button"
            onClick={onRestore}
            className="seneca-trash-item__restore-btn"
            title={restoreLabel}
            aria-label={restoreLabel}
          >
            <RotateCcw size={16} />
          </button>
          <button
            type="button"
            onClick={onDelete}
            className="seneca-trash-item__delete-btn"
            title={deleteLabel}
            aria-label={deleteLabel}
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
