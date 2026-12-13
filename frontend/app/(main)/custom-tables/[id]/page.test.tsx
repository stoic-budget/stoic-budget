// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  createRow: vi.fn(() => ({ id: 'temp-1' })),
  openAdd: vi.fn(),
  columns: [] as { key: string }[],
}));

// The page only wires its state to the grid: a state that answers anything with nothing.
vi.mock('./hooks/useCustomTablePage', () => {
  const anything = (): unknown =>
    new Proxy(() => undefined, {
      get: (_target, key) => (key === Symbol.toPrimitive ? () => '' : anything()),
    });
  return {
    useCustomTablePage: () => ({
      labels: anything(),
      data: { loading: false, table: { id: 'table-1' } },
      columns: mocks.columns,
      filters: { filters: [] },
      grid: { rows: [], total: 0 },
      groups: {},
      summaries: {},
      mutations: { createRow: mocks.createRow },
      columnEditor: { openAdd: mocks.openAdd, dialog: {} },
      selectedIds: [],
      convert: {},
      paste: {},
    }),
  };
});
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'table-1' }) }));
vi.mock('@/app/components/mobile/quick-actions-store', () => ({ useQuickActions: () => undefined }));
vi.mock('./components/TableGrid', () => ({
  TableGrid: ({ onAddRow }: { onAddRow: () => void }) => (
    <button type="button" onClick={onAddRow}>
      add-row
    </button>
  ),
}));
vi.mock('./components/cells/formatCell', () => ({ withConvertedFormulas: () => [] }));
vi.mock('./components/ColumnDialog', () => ({ ColumnDialog: () => null }));
vi.mock('./components/ImportPreviewDialog', () => ({ ImportPreviewDialog: () => null }));
vi.mock('./components/SendToStatementsDialog', () => ({ SendToStatementsDialog: () => null }));
vi.mock('./components/SummariesBar', () => ({ SummariesBar: () => null }));
vi.mock('./components/TablePageHeader', () => ({ TablePageHeader: () => null }));
vi.mock('@/app/components/ConfirmModal', () => ({ default: () => null }));

import CustomTableDetailPage from './page';

const addRow = () => {
  render(<CustomTableDetailPage />);
  fireEvent.click(screen.getByText('add-row'));
};

describe('custom table: Add row', () => {
  beforeEach(() => {
    mocks.createRow.mockClear();
    mocks.openAdd.mockClear();
  });

  it('asks for a column first when the table has none', () => {
    mocks.columns = [];
    addRow();

    expect(mocks.openAdd).toHaveBeenCalledTimes(1);
    expect(mocks.createRow).not.toHaveBeenCalled();
  });

  it('adds a row to a table that has a column', () => {
    mocks.columns = [{ key: 'name' }];
    addRow();

    expect(mocks.createRow).toHaveBeenCalledTimes(1);
    expect(mocks.openAdd).not.toHaveBeenCalled();
  });
});
