// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CreateExpenseDrawer from './CreateExpenseDrawer';

vi.mock('./ExpenseAccountField', () => ({ ExpenseAccountField: () => null }));
vi.mock('./RecentEntryChips', () => ({ RecentEntryChips: () => null }));
vi.mock('./ScanImportLinks', () => ({ ScanImportLinks: () => null }));
vi.mock('@/app/hooks/useIsMobile', () => ({ useIsMobile: () => false }));
vi.mock('@mui/x-date-pickers/DatePicker', () => ({
  DatePicker: () => <input aria-label="Date" readOnly />,
}));

const RATE_NAME = 'Reduced rate';

type CreateTaxRate = NonNullable<ComponentProps<typeof CreateExpenseDrawer>['onCreateTaxRate']>;

let root: Root;

async function saveTaxRate(percentage: string, onCreateTaxRate: CreateTaxRate) {
  const container = document.createElement('div');
  document.body.innerHTML = '';
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      <CreateExpenseDrawer
        open
        initialMode="manual"
        categories={[]}
        taxRates={[]}
        onClose={() => undefined}
        onSubmitScan={async () => undefined}
        onSubmitManual={async () => undefined}
        onCreateTaxRate={onCreateTaxRate}
      />,
    );
  });
  await act(async () => {
    fireEvent.change(screen.getByLabelText(/amount/i), { target: { value: '20' } });
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /tax optional/i }));
  });
  await act(async () => {
    fireEvent.change(screen.getByLabelText(/tax rate name/i), { target: { value: RATE_NAME } });
    fireEvent.change(screen.getByLabelText(/tax percentage/i), { target: { value: percentage } });
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /save tax rate/i }));
  });
}

describe('CreateExpenseDrawer new tax rate percentage', () => {
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it('reads a decimal comma, as the percentage is typed in much of the world', async () => {
    const onCreateTaxRate = vi.fn<CreateTaxRate>().mockResolvedValue({
      id: 'tax-reduced',
      name: RATE_NAME,
      rate: 5.5,
      isDefault: false,
      isEnabled: true,
    });

    await saveTaxRate('5,5', onCreateTaxRate);

    await waitFor(() => {
      expect(onCreateTaxRate).toHaveBeenCalledWith({ name: RATE_NAME, rate: 5.5, isEnabled: true });
    });
  });

  it('asks for the percentage instead of saving an empty field as a 0% rate', async () => {
    const onCreateTaxRate = vi.fn<CreateTaxRate>();

    await saveTaxRate('', onCreateTaxRate);

    expect(onCreateTaxRate).not.toHaveBeenCalled();
    expect(screen.getByText(/tax percentage must be between 0 and 100/i)).toBeTruthy();
  });
});
