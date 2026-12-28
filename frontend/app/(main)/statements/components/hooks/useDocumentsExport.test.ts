// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StatementLike } from '../StatementsListView.utils';
import type { StatementsStatement } from './statementsViewTypes';
import { useDocumentsExport } from './useDocumentsExport';
import { DOWNLOAD_ALL_ACTION, useSelectionActions } from './useSelectionActions';

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  commands: vi.fn(),
}));

vi.mock('@/app/lib/api', () => ({ default: { get: mocks.get, post: mocks.post } }));
vi.mock('react-hot-toast', () => ({
  default: { success: mocks.success, error: mocks.error, loading: () => 'zip' },
}));
vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({
    exported: { value: 'Exported {count}' },
    exportFailed: { value: 'Export failed' },
    preparing: { value: 'Preparing' },
    done: { value: 'Done' },
    partial: { value: 'Missing: {count}' },
    failed: { value: 'No ZIP' },
    downloadAll: { value: 'Download all {count}' },
  }),
}));
vi.mock('./useDocumentSelectionCommands', () => ({
  useDocumentSelectionCommands: () => mocks.commands(),
}));

const statement = { id: 'statement-1', source: 'statement' } as StatementLike;
const receipt = { id: 'receipt-1', source: 'scan' } as StatementLike;

const zip = (missing: string) => ({
  data: new Blob(['zip']),
  headers: { 'x-missing-files': missing },
});
const run = (documents: StatementLike[]) => {
  const { result } = renderHook(() => useDocumentsExport());
  return result.current(documents);
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  URL.createObjectURL = vi.fn(() => 'blob:file');
  URL.revokeObjectURL = vi.fn();
});

describe('useDocumentsExport', () => {
  it('asks for no file the viewer may not open', async () => {
    const withheld = { ...statement, id: 'statement-2', fileAvailable: false } as StatementLike;
    mocks.get.mockResolvedValue({ data: new Blob(['file']) });

    expect(await run([withheld])).toBe(false);
    expect(await run([withheld, receipt])).toBe(true);

    expect(mocks.get).toHaveBeenCalledTimes(1);
    expect(mocks.get).toHaveBeenCalledWith('/receipts/receipt-1/file', { responseType: 'blob' });
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it('saves a single document as its own file', async () => {
    mocks.get.mockResolvedValue({ data: new Blob(['receipt']) });
    expect(await run([receipt])).toBe(true);
    expect(mocks.get).toHaveBeenCalledWith('/receipts/receipt-1/file', { responseType: 'blob' });
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it('asks for one ZIP of several documents, receipts apart from statements', async () => {
    mocks.post.mockResolvedValue(zip('0'));
    expect(await run([receipt, statement])).toBe(true);
    expect(mocks.post).toHaveBeenCalledWith(
      '/statements/export-zip',
      { receiptIds: ['receipt-1'], statementIds: ['statement-1'] },
      { responseType: 'blob' },
    );
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(mocks.success).toHaveBeenCalledWith('Done', { id: 'zip' });
  });

  it('says how many files are missing from the ZIP', async () => {
    mocks.post.mockResolvedValue(zip('3'));
    await run([receipt, statement]);
    expect(mocks.error).toHaveBeenCalledWith(
      'Missing: 3',
      expect.objectContaining({ id: 'zip' }),
    );
    expect(mocks.success).not.toHaveBeenCalled();
  });

  it('reports a ZIP that could not be made', async () => {
    mocks.post.mockRejectedValue(new Error('404'));
    expect(await run([receipt, statement])).toBe(false);
    expect(mocks.error).toHaveBeenCalledWith('No ZIP', { id: 'zip' });
  });
});

describe('useSelectionActions', () => {
  const exportCommand = { id: 'documents.export', group: 'page', label: 'Export' };
  const actions = (total: number, selectedCount: number) => {
    mocks.commands.mockReturnValue([exportCommand, { id: 'documents.clearSelection' }]);
    const displayStatements = Array.from({ length: total }, (_, index) => ({
      id: `receipt-${index}`,
      source: 'scan',
    })) as StatementsStatement[];
    const view = { displayStatements, selectedCount } as Parameters<typeof useSelectionActions>[0];
    return renderHook(() => useSelectionActions(view, vi.fn())).result.current;
  };

  it('offers everything the filters found, past the page on screen', async () => {
    mocks.post.mockResolvedValue(zip('0'));
    const offered = actions(130, 25);
    expect(offered.map(action => action.id)).toEqual([
      'documents.export',
      DOWNLOAD_ALL_ACTION,
      'documents.clearSelection',
    ]);
    expect(offered[1]?.label).toBe('Download all 130');

    offered[1]?.run();
    await vi.waitFor(() => expect(mocks.success).toHaveBeenCalled());
    expect(mocks.post.mock.calls[0]?.[1].receiptIds).toHaveLength(130);
  });

  it('offers nothing more when the selection already is everything', () => {
    expect(actions(25, 25).map(action => action.id)).not.toContain(DOWNLOAD_ALL_ACTION);
  });
});
