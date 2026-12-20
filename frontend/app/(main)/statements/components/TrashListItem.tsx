'use client';

import { RotateCcw, Trash2 } from '@/app/components/icons';
import { Checkbox } from '@/app/components/ui/checkbox';
import type { TrashEntityType } from './trash-utils';

export type TrashListItemModel = {
  id: string;
  fileName: string;
  bankName: string;
  fileType: string;
  entityType?: TrashEntityType;
  deletedAt?: string | null;
  createdAt: string;
};

type Props = {
  item: TrashListItemModel;
  selected: boolean;
  onToggleSelect: () => void;
  onRestore: () => void;
  onDelete: () => void;
  bankDisplayName: string;
  typeLabel: string;
  deletedAtLabel: string;
  autoDeleteAtLabel: string;
  deletedAtCaption: string;
  autoDeleteAtCaption: string;
  restoreLabel: string;
  deleteLabel: string;
};

export function TrashListItem({
  item,
  selected,
  onToggleSelect,
  onRestore,
  onDelete,
  bankDisplayName,
  typeLabel,
  deletedAtLabel,
  autoDeleteAtLabel,
  deletedAtCaption,
  autoDeleteAtCaption,
  restoreLabel,
  deleteLabel,
}: Props) {
  return (
    <div className="seneca-trash-item">
      <div className="seneca-trash-item__inner">
        <div className="seneca-trash-item__type-col">
          <Checkbox
            checked={selected}
            onCheckedChange={onToggleSelect}
            style={{ height: 16, width: 16 }}
          />
          <div className="seneca-trash-item__type-label">
            <span>{typeLabel}</span>
          </div>
        </div>

        <div className="seneca-trash-item__dates-col">
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span className="seneca-trash-item__date-label">{deletedAtCaption}</span>
            <span style={{ fontVariantNumeric: 'tabular-nums' }}>{deletedAtLabel}</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span className="seneca-trash-item__date-label">{autoDeleteAtCaption}</span>
            <span style={{ fontVariantNumeric: 'tabular-nums' }}>{autoDeleteAtLabel}</span>
          </div>
        </div>

        <div className="seneca-trash-item__file-col">
          <div style={{ minWidth: 0 }}>
            <p
              style={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                fontWeight: 500,
                color: 'var(--foreground)',
              }}
            >
              {item.fileName}
            </p>
            {bankDisplayName ? (
              <p
                style={{
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  fontSize: 12,
                  color: 'var(--muted-foreground)',
                }}
              >
                {bankDisplayName}
              </p>
            ) : null}
          </div>
        </div>

        <div className="seneca-trash-item__actions">
          <button
            type="button"
            onClick={event => {
              event.stopPropagation();
              onRestore();
            }}
            className="seneca-trash-item__restore-btn"
            title={restoreLabel}
            aria-label={restoreLabel}
          >
            <RotateCcw size={16} />
          </button>
          <button
            type="button"
            onClick={event => {
              event.stopPropagation();
              onDelete();
            }}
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
