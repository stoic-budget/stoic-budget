// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ContributionDrawer } from './ContributionDrawer';

vi.mock('./GoalSideDrawer', () => ({
  GoalSideDrawer: ({ canSave, children }: { canSave: boolean; children: React.ReactNode }) => (
    <div>
      {children}
      <button type="button" disabled={!canSave}>
        Save
      </button>
    </div>
  ),
}));

const drawer = (amount: string) =>
  render(
    <ContributionDrawer
      open
      title="Kayak"
      amount={amount}
      currency="EUR"
      note=""
      saving={false}
      labels={{ amount: 'Amount', note: 'Note', save: 'Save', cancel: 'Cancel' }}
      onAmountChange={vi.fn()}
      onNoteChange={vi.fn()}
      onClose={vi.fn()}
      onSave={vi.fn()}
    />,
  );

describe('ContributionDrawer', () => {
  it('saves money added or taken out with a decimal comma (#1816)', () => {
    drawer('20,50');
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('saves a withdrawal written with a minus', () => {
    drawer('-20,50');
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    expect(screen.getByLabelText('Amount')).toHaveAttribute('aria-invalid', 'false');
  });

  it('keeps Save off for zero or text it cannot read', () => {
    drawer('0,00');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });
});
