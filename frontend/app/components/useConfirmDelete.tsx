'use client';

import { useState } from 'react';
import { useIntlayer } from '@/app/i18n';
import ConfirmModal from './ConfirmModal';

/**
 * Asks before a list row is deleted: its trash button sits next to the pencil,
 * and one stray tap must not lose the record. Render `dialog` once on the page.
 */
export function useConfirmDelete(
  items: ReadonlyArray<{ id: string; name: string }>,
  remove: (id: string) => void,
): { ask: (id: string) => void; dialog: React.JSX.Element } {
  const ui = useIntlayer('uiShell');
  const [id, setId] = useState<string | null>(null);
  const name = items.find(item => item.id === id)?.name ?? '';

  return {
    ask: setId,
    dialog: (
      <ConfirmModal
        isOpen={id !== null}
        onClose={() => setId(null)}
        onConfirm={() => {
          if (id !== null) remove(id);
        }}
        title={ui.deleteQuestion.value.replace('{{name}}', name)}
        message={ui.cannotBeUndone.value}
        confirmText={ui.deleteItem.value}
        isDestructive
      />
    ),
  };
}
