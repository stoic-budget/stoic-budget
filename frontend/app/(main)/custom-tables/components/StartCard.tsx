'use client';

import type { ReactNode } from 'react';
import { Check } from '@/app/components/icons';

interface StartCardProps {
  /** One choice of a set (a radio with a check); left out, the card is a button that opens something. */
  checked?: boolean;
  icon: ReactNode;
  name: string;
  description: string;
  /** The quiet last line, e.g. a column count. */
  footnote?: string;
  onClick: () => void;
  /** Set when the card opens a dialog rather than a screen. */
  hasPopup?: 'dialog';
  tourId?: string;
}

export function StartCard(props: StartCardProps): React.JSX.Element {
  const { checked, icon, name, description, footnote, onClick, hasPopup, tourId } = props;
  const choice = checked !== undefined;
  return (
    <button
      type="button"
      {...(choice ? { role: 'radio', 'aria-checked': checked } : { 'aria-haspopup': hasPopup })}
      className="seneca-ct__template"
      data-tour-id={tourId}
      onClick={onClick}
    >
      {checked ? (
        <span className="seneca-ct__template-check" aria-hidden="true">
          <Check size={14} />
        </span>
      ) : null}
      <span className="seneca-ct__template-icon">{icon}</span>
      <span className="seneca-ct__template-name">{name}</span>
      <span className="seneca-ct__template-desc">{description}</span>
      {footnote ? <span className="seneca-ct__template-count">{footnote}</span> : null}
    </button>
  );
}
