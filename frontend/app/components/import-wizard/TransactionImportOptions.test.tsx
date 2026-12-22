import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { initialImportChoices } from './import-choices';
import { TransactionImportOptions } from './TransactionImportOptions';

vi.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: [] }) }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('./app-import/AppImportButton', () => ({ AppImportButton: () => null }));

const HELD = 3;
const choices = initialImportChoices(
  { currency: 'EUR', replaces: 's-1', replacesRows: HELD },
  'EUR',
);

describe('replacing a statement with fewer rows', () => {
  it('shows both counts and takes the new one as agreed', () => {
    const onChange = vi.fn();
    render(<TransactionImportOptions choices={choices} onChange={onChange} newRows={1} />);

    const row = screen.getByTestId('import-wizard-fewer-rows');
    expect(row.textContent).toContain(String(HELD));
    expect(row.textContent).toContain('1');
    expect(row.textContent).not.toContain('{{');
    fireEvent.click(row.querySelector('input, [role="checkbox"]') as Element);

    expect(onChange).toHaveBeenCalledWith({ confirmedRows: 1 });
  });

  it('asks nothing when no row is lost', () => {
    render(<TransactionImportOptions choices={choices} onChange={vi.fn()} newRows={HELD} />);

    expect(screen.queryByTestId('import-wizard-fewer-rows')).toBeNull();
  });
});
