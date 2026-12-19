import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ForecastAddExpense } from './ForecastAddExpense';

const openCreateDrawer = vi.fn();
const invalidateQueries = vi.fn();
let reload: () => Promise<unknown> = async () => undefined;

vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries }) }));
vi.mock('@/app/contexts/WorkspaceContext', () => ({
  useWorkspace: () => ({ currentWorkspace: { currency: 'eur' } }),
}));
vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({ add: 'Add an expense you expect', hint: 'Dated bills are counted.' }),
}));
vi.mock('@/app/(main)/statements/components/payables/hooks/usePayablesLabels', () => ({
  usePayablesLabels: () => ({ labels: { toasts: {}, drawer: {} } }),
}));
vi.mock('@/app/(main)/statements/components/payables/hooks/usePayableActions', () => ({
  usePayableActions: (options: { reload: () => Promise<unknown> }) => {
    reload = options.reload;
    return {
      drawerOpen: false,
      editingPayable: null,
      saving: false,
      openCreateDrawer,
      closeDrawer: vi.fn(),
      handleSave: vi.fn(),
    };
  },
}));
vi.mock('@/app/(main)/statements/components/payables/CreatePayableDrawer', () => ({
  CreatePayableDrawer: ({ open }: { open: boolean }) => (open ? <div>drawer</div> : null),
}));

describe('ForecastAddExpense', () => {
  it('says that dated bills count, and opens the bill form from the forecast', () => {
    render(<ForecastAddExpense />);

    expect(screen.getByText('Dated bills are counted.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add an expense you expect' }));
    expect(openCreateDrawer).toHaveBeenCalledOnce();
  });

  it('reads the forecast again after a bill is saved', async () => {
    render(<ForecastAddExpense />);

    await reload();
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['forecast'] });
  });
});
