'use client';

import type React from 'react';
import { RotateCcw, Trash2 } from '@/app/components/icons';

type Props = {
  /** "Selected: 2". Left out where the list has no count of its own to show. */
  selectedLabel?: string;
  restoreLabel: string;
  deleteLabel: string;
  emptyLabel: string;
  /** The list's search button, beside Empty trash. */
  search?: React.ReactNode;
  /** Restore and Delete work on the selection. */
  selectionDisabled: boolean;
  emptyDisabled: boolean;
  onRestore: () => void;
  onDelete: () => void;
  onEmpty: () => void;
};

/** The first row of a trash block: actions on the selection, and emptying the trash on the right. */
export function TrashActionsRow({
  selectedLabel,
  restoreLabel,
  deleteLabel,
  emptyLabel,
  search,
  selectionDisabled,
  emptyDisabled,
  onRestore,
  onDelete,
  onEmpty,
}: Props): React.JSX.Element {
  return (
    <div className="seneca-trash-list__actions-row">
      {selectedLabel ? <span className="seneca-trash-list__selected">{selectedLabel}</span> : null}
      <button
        type="button"
        onClick={onRestore}
        disabled={selectionDisabled}
        className="seneca-trash-list__restore-btn"
      >
        <RotateCcw size={14} />
        {restoreLabel}
      </button>
      <button
        type="button"
        onClick={onDelete}
        disabled={selectionDisabled}
        className="seneca-trash-list__delete-btn"
      >
        <Trash2 size={14} />
        {deleteLabel}
      </button>
      <span style={{ flex: 1 }} />
      {search}
      <button
        type="button"
        onClick={onEmpty}
        disabled={emptyDisabled}
        className="seneca-trash-list__empty-btn"
      >
        {emptyLabel}
      </button>
    </div>
  );
}
