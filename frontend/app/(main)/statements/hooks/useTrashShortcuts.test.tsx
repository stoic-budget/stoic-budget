import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useTrashShortcuts } from './useTrashShortcuts';

function press(target: Element, init: KeyboardEventInit) {
  target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
}

function setup() {
  const handlers = {
    onSelectAll: vi.fn(),
    onClearSelection: vi.fn(),
    onRestore: vi.fn(),
    onDelete: vi.fn(),
  };
  renderHook(() => useTrashShortcuts({ enabled: true, selectedCount: 2, ...handlers }));
  return handlers;
}

describe('useTrashShortcuts', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('restores and deletes the selection from the page', () => {
    const h = setup();
    press(document.body, { code: 'KeyR', key: 'R', shiftKey: true });
    press(document.body, { code: 'Delete', key: 'Delete', shiftKey: true });
    expect(h.onRestore).toHaveBeenCalledTimes(1);
    expect(h.onDelete).toHaveBeenCalledTimes(1);
  });

  it('does nothing while a dialog has focus', () => {
    const h = setup();
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    const button = document.createElement('button');
    dialog.appendChild(button);
    document.body.appendChild(dialog);
    press(button, { code: 'Delete', key: 'Delete', shiftKey: true });
    press(button, { code: 'KeyR', key: 'R', shiftKey: true });
    press(button, { code: 'KeyA', key: 'a', ctrlKey: true });
    press(button, { code: 'Escape', key: 'Escape' });
    expect(h.onDelete).not.toHaveBeenCalled();
    expect(h.onRestore).not.toHaveBeenCalled();
    expect(h.onSelectAll).not.toHaveBeenCalled();
    expect(h.onClearSelection).not.toHaveBeenCalled();
  });
});
