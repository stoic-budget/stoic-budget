'use client';

import { useIntlayer } from '@/app/i18n';
import { setChoosingColumns } from './choose-columns-store';

/** Where Teach sits for a PDF: the amount cell of a statement that could not be read. */
export function ChooseColumnsButton({ statementId }: { statementId: string }): React.JSX.Element {
  const t = useIntlayer('importWizard');
  return (
    <span className="seneca-pdf-teach__teach-cell">
      <button
        type="button"
        className="seneca-pdf-teach__teach-btn"
        data-testid="statement-choose-columns"
        onClick={event => {
          event.stopPropagation();
          setChoosingColumns(statementId);
        }}
      >
        {t.chooseColumns}
      </button>
    </span>
  );
}
