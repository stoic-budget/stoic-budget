// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { previewOf, useStatementPreview } from './useStatementPreview';

describe('useStatementPreview', () => {
  it('opens no preview for a file the viewer may not open', () => {
    const { result } = renderHook(() => useStatementPreview());
    const open = { id: 'statement-1', fileName: 'march.pdf' };

    act(() => result.current.openPreview(previewOf({ ...open, fileAvailable: false })));
    expect(result.current.preview.isOpen).toBe(false);

    act(() => result.current.openPreview(previewOf(open)));
    expect(result.current.preview.isOpen).toBe(true);
  });

  it('marks a locked or damaged file as one with nothing to teach on', () => {
    const open = { id: 'statement-1', fileName: 'march.pdf' };
    expect(previewOf(open).unread).toBe(false);
    expect(previewOf({ ...open, parsingDetails: { passwordRequired: true } }).unread).toBe(true);
    expect(previewOf({ ...open, parsingDetails: { fileDamaged: true } }).unread).toBe(true);
    expect(previewOf({ ...open, parsingDetails: { fileUnreadable: true } }).unread).toBe(true);
  });
});
