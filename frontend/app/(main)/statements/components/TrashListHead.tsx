'use client';

import type React from 'react';
import { Checkbox } from '@/app/components/ui/checkbox';
import { tokens } from '@/lib/theme-tokens';

type Props = {
  labels: {
    selectAll: string;
    typeHeader: string;
    deletedAtHeader: string;
    autoDeleteHeader: string;
    nameHeader: string;
    actionsHeader: string;
  };
  checked?: boolean;
  indeterminate?: boolean;
  /** The skeleton draws the same head with a checkbox that does nothing. */
  disabled?: boolean;
  onToggleAll?: (checked: boolean) => void;
};

const BOX_STYLE = { height: 16, width: 16, borderRadius: tokens.radius.xs };

/** The select-all row on a phone and the column titles from tablet width up. */
export function TrashListHead({
  labels,
  checked,
  indeterminate,
  disabled,
  onToggleAll,
}: Props): React.JSX.Element {
  const box = (
    <Checkbox
      checked={checked}
      indeterminate={indeterminate}
      disabled={disabled}
      onCheckedChange={onToggleAll}
      style={BOX_STYLE}
      aria-label={labels.selectAll}
    />
  );
  return (
    <>
      <div className="seneca-trash-list__select-all-mobile">
        {box}
        <span style={{ fontSize: 14, color: 'var(--text-muted)' }}>{labels.selectAll}</span>
      </div>
      <div className="seneca-trash-list__thead">
        <div style={{ width: 16 }}>{box}</div>
        <div style={{ width: 176 }}>{labels.typeHeader}</div>
        <div style={{ width: 440, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <span>{labels.deletedAtHeader}</span>
          <span>{labels.autoDeleteHeader}</span>
        </div>
        <div style={{ flex: 1 }}>{labels.nameHeader}</div>
        <div style={{ width: 144, textAlign: 'right' }}>{labels.actionsHeader}</div>
      </div>
    </>
  );
}
