import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UnpricedNotice } from './UnpricedNotice';

const canEdit = vi.hoisted(() => ({ value: true }));
vi.mock('@/app/hooks/useWorkspacePermission', () => ({
  useWorkspacePermission: (permission: string) => permission === 'wallet.edit' && canEdit.value,
}));

const unpriced = [
  { asset: 'TON', amount: '9', needsCoin: true },
  { asset: 'ZZQ', amount: '5' },
];

describe('UnpricedNotice', () => {
  beforeEach(() => {
    canEdit.value = true;
  });

  it('offers "Choose coin" only for a ticker no coin is known for', () => {
    const onChoose = vi.fn();
    render(<UnpricedNotice unpriced={unpriced} onChoose={onChoose} />);

    expect(screen.getByText(/9 TON, 5 ZZQ/)).toBeInTheDocument();
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Choose the coin for TON' }));
    expect(onChoose).toHaveBeenCalledWith('TON');
  });

  it('shows no button to someone who may not edit wallets', () => {
    canEdit.value = false;
    render(<UnpricedNotice unpriced={unpriced} onChoose={vi.fn()} />);

    expect(screen.getByText(/9 TON/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says nothing when every coin is priced', () => {
    const { container } = render(<UnpricedNotice unpriced={[]} onChoose={vi.fn()} />);

    expect(container).toBeEmptyDOMElement();
  });
});
