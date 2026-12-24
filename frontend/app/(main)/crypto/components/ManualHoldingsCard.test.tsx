import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ManualHoldingsDialog } from './ManualHoldingsCard';

vi.mock('@/app/hooks/useWorkspacePermission', () => ({ useWorkspacePermission: () => true }));

const labels = {
  title: 'Coins you keep yourself',
  add: 'Add',
  ticker: 'Ticker',
  amount: 'Amount',
  costPerUnit: 'Cost per unit',
  save: 'Save',
  cancel: 'Cancel',
  remove: 'Remove',
};

const typeCost = (cost: string) => {
  const onSave = vi.fn(async () => true);
  render(
    <ManualHoldingsDialog
      open
      onClose={vi.fn()}
      balances={[]}
      saving={false}
      labels={labels}
      onSave={onSave}
      onRemove={vi.fn()}
    />,
  );
  fireEvent.change(screen.getByLabelText('Ticker'), { target: { value: 'acme' } });
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '2' } });
  fireEvent.change(screen.getByLabelText('Cost per unit'), { target: { value: cost } });
  return { onSave, save: screen.getByRole('button', { name: 'Save' }) };
};

describe('ManualHoldingsDialog cost per unit', () => {
  it.each([
    ['58000,5', 58000.5],
    ['0.00001234', 0.00001234],
    ['', undefined],
  ])('saves "%s" as %s', (typed, costPerUnit) => {
    const { onSave, save } = typeCost(typed);
    fireEvent.click(save);

    expect(onSave).toHaveBeenCalledWith({ asset: 'ACME', amount: '2', costPerUnit });
  });

  it.each(['1,500', 'about 10', '-1'])('does not save a cost it cannot read: "%s"', typed => {
    expect(typeCost(typed).save).toBeDisabled();
  });
});
