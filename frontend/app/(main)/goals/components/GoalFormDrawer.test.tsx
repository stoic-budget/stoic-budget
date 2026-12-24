// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { GoalFormDrawer } from './GoalFormDrawer';

vi.mock('./GoalCoverPicker', () => ({
  GoalCoverPicker: ({ open, name }: { open: boolean; name: string }) =>
    open ? <p data-testid="picker">{name}</p> : null,
}));
vi.mock('./GoalSideDrawer', () => ({
  GoalSideDrawer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('./GoalAccountField', () => ({ GoalAccountField: () => null }));
vi.mock('./GoalCoverThumb', () => ({ GoalCoverThumb: () => null }));
vi.mock('@/app/components/CustomDatePicker', () => ({
  default: ({ clearable }: { clearable?: boolean }) =>
    clearable ? <p data-testid="clearable-date" /> : null,
}));

describe('GoalFormDrawer', () => {
  it('gives the cover picker the name typed in the form', () => {
    render(
      <GoalFormDrawer
        open
        title="New goal"
        form={{ name: 'Lisbon trip', targetAmount: 0, targetDate: '', walletId: null }}
        saving={false}
        currentCover={null}
        accounts={[]}
        labels={{
          name: 'Name',
          target: 'Target',
          date: 'Date',
          save: 'Save',
          cancel: 'Cancel',
          cover: 'Cover',
          chooseCover: 'Choose',
          picker: {} as React.ComponentProps<typeof GoalFormDrawer>['labels']['picker'],
        }}
        onChange={vi.fn()}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />,
    );

    // The deadline is optional, so it can be taken off with one button.
    expect(screen.getByTestId('clearable-date')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Choose' }));

    expect(screen.getByTestId('picker')).toHaveTextContent('Lisbon trip');
  });

  it('reads the target in the goal currency: 12.345 dinar, not 12,345 (#1816)', () => {
    const onChange = vi.fn();
    render(
      <GoalFormDrawer
        open
        title="New goal"
        form={{ name: 'Kayak', targetAmount: 0, targetDate: '', walletId: null }}
        currency="KWD"
        saving={false}
        currentCover={null}
        accounts={[]}
        labels={{
          name: 'Name',
          target: 'Target',
          date: 'Date',
          save: 'Save',
          cancel: 'Cancel',
          cover: 'Cover',
          chooseCover: 'Choose',
          picker: {} as React.ComponentProps<typeof GoalFormDrawer>['labels']['picker'],
        }}
        onChange={onChange}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByLabelText('Target'), { target: { value: '12.345' } });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ targetAmount: 12.345 }));
  });
});
