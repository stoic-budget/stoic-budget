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
vi.mock('@/app/components/CustomDatePicker', () => ({
  default: ({ clearable }: { clearable?: boolean }) =>
    clearable ? <p data-testid="clearable-date" /> : null,
}));

const labels: React.ComponentProps<typeof GoalFormDrawer>['labels'] = {
  name: 'Name',
  target: 'Target',
  date: 'Date',
  save: 'Save',
  cancel: 'Cancel',
  cover: 'Cover',
  chooseCover: 'Choose',
  picker: {} as React.ComponentProps<typeof GoalFormDrawer>['labels']['picker'],
};

describe('GoalFormDrawer', () => {
  it('shows a picked photo before the goal is saved', () => {
    const photoId = 'photo-1';
    render(
      <GoalFormDrawer
        open
        title="New goal"
        form={{
          name: 'Lisbon trip',
          targetAmount: 0,
          targetDate: '',
          walletId: null,
          cover: { kind: 'photo', photoId, attribution: 'Photo by Member One' },
        }}
        saving={false}
        currentCover={null}
        accounts={[]}
        labels={labels}
        onChange={vi.fn()}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />,
    );

    expect(screen.getByRole('img', { name: 'Cover' }).getAttribute('src')).toMatch(
      new RegExp(`/goals/covers/preview/${photoId}$`),
    );
  });

  it.each([
    ['keeps the stored photo while the cover is untouched', undefined, '/uploads/goal-covers/old.jpg'],
    ['drops the stored photo once the cover is removed', null, null],
  ])('%s', (_title, cover, src) => {
    render(
      <GoalFormDrawer
        open
        title="Edit goal"
        form={{ name: 'Lisbon trip', targetAmount: 900, targetDate: '', walletId: null, cover }}
        saving={false}
        currentCover={{
          kind: 'photo',
          url: '/uploads/goal-covers/old.jpg',
          attribution: null,
          sourceUrl: null,
        }}
        accounts={[]}
        labels={labels}
        onChange={vi.fn()}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />,
    );

    const shown = screen.getByRole('img', { name: 'Cover' }).getAttribute('src');
    if (src) {
      expect(shown).toMatch(new RegExp(`${src}$`));
    } else {
      expect(shown).toBeNull();
    }
  });

  it('gives the cover picker the name typed in the form', () => {
    render(
      <GoalFormDrawer
        open
        title="New goal"
        form={{ name: 'Lisbon trip', targetAmount: 0, targetDate: '', walletId: null }}
        saving={false}
        currentCover={null}
        accounts={[]}
        labels={labels}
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
        labels={labels}
        onChange={onChange}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByLabelText('Target'), { target: { value: '12.345' } });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ targetAmount: 12.345 }));
  });
});
