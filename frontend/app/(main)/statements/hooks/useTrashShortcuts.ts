'use client';

import { useKeyboardShortcuts } from '@/app/hooks/use-keyboard-shortcuts';
import { TRASH_BINDINGS } from '@/app/lib/keyboard-shortcuts';
import { insideOverlay } from '../components/hooks/useDocumentSelectionCommands';

type Props = {
  enabled: boolean;
  selectedCount: number;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onRestore: () => void;
  onDelete: () => void;
};

/** The trash page's keys. `/` for search comes from the app-wide shortcut the search button listens to. */
export function useTrashShortcuts({
  enabled,
  selectedCount,
  onSelectAll,
  onClearSelection,
  onRestore,
  onDelete,
}: Props): void {
  useKeyboardShortcuts(
    {
      [TRASH_BINDINGS.selectAll]: event => {
        event.preventDefault();
        onSelectAll();
      },
      [TRASH_BINDINGS.clearSelection]: event => {
        // Escape in a dialog closes the dialog, not the selection.
        if (selectedCount > 0 && !insideOverlay(event)) {
          onClearSelection();
        }
      },
      [TRASH_BINDINGS.restore]: event => {
        event.preventDefault();
        if (selectedCount > 0) {
          onRestore();
        }
      },
      [TRASH_BINDINGS.deleteSelected]: event => {
        event.preventDefault();
        if (selectedCount > 0) {
          onDelete();
        }
      },
    },
    enabled,
  );
}
