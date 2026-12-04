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
  // The name is taken when asked, and stays while the dialog fades out.
  const [target, setTarget] = useState({ id: '', name: '' });
  const [open, setOpen] = useState(false);

  return {
    ask: id => {
      setTarget({ id, name: items.find(item => item.id === id)?.name ?? '' });
      setOpen(true);
    },
    dialog: (
      <ConfirmModal
        isOpen={open}
        onClose={() => setOpen(false)}
        onConfirm={() => remove(target.id)}
        // A function, so a "$" in a name is not read as a replacement pattern.
        title={ui.deleteQuestion.value.replace('{{name}}', () => target.name)}
        message={ui.cannotBeUndone.value}
        confirmText={ui.deleteItem.value}
        isDestructive
      />
    ),
  };
}
