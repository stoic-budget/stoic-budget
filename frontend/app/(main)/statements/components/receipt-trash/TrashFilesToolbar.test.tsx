// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setReceiptTrashCount } from './receipt-trash-count';
import { TrashFilesHeading, useHideFilesToolbar } from './TrashFilesToolbar';

vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({ filesTitle: { value: 'Files' } }),
}));

/** The files list as TrashListView wires it: hidden as a whole, and a heading above its controls. */
function FilesList({ files }: { files: number }) {
  const hidden = useHideFilesToolbar(files);
  return (
    <div data-testid="files-list" hidden={hidden}>
      <TrashFilesHeading />
      <input aria-label="Search in trash..." />
    </div>
  );
}

describe('the files list beside the receipts section', () => {
  afterEach(() => {
    act(() => setReceiptTrashCount(0));
  });

  it('looks as before when only files are in the trash: shown, no heading', () => {
    render(<FilesList files={3} />);
    expect(screen.getByTestId('files-list').hidden).toBe(false);
    expect(screen.queryByText('Files')).toBeNull();
  });

  it('steps aside, search and buttons with it, when only receipts are in the trash', () => {
    act(() => setReceiptTrashCount(2));
    render(<FilesList files={0} />);
    expect(screen.getByTestId('files-list').hidden).toBe(true);
    expect(screen.queryByText('Files')).toBeNull();
  });

  it('names the files when both are listed, so the two sets of buttons are not confused', () => {
    act(() => setReceiptTrashCount(2));
    render(<FilesList files={3} />);
    expect(screen.getByTestId('files-list').hidden).toBe(false);
    expect(screen.getByText('Files')).toBeTruthy();
  });

  it('shows the files list (and its empty state) when neither is in the trash', () => {
    render(<FilesList files={0} />);
    expect(screen.getByTestId('files-list').hidden).toBe(false);
    expect(screen.queryByText('Files')).toBeNull();
  });
});
