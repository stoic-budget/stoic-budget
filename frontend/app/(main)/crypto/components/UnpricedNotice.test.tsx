import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UnpricedNotice } from './UnpricedNotice';

const openCoinCard = vi.hoisted(() => vi.fn());
vi.mock('../hooks/coin-card-store', () => ({ openCoinCard }));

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
    openCoinCard.mockClear();
  });

  it('offers "Choose coin" only for a ticker no coin is known for', () => {
    const onChoose = vi.fn();
    render(<UnpricedNotice unpriced={unpriced} onChoose={onChoose} />);

    expect(screen.getByRole('alert')).toHaveTextContent(/9 TON, 5 ZZQ/);
    expect(screen.getAllByRole('button', { name: /^Choose/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Choose the coin for TON' }));
    expect(onChoose).toHaveBeenCalledWith('TON');
    // The picker's button opens the picker only, not the coin card.
    expect(openCoinCard).not.toHaveBeenCalled();
  });

  it('shows no button to someone who may not edit wallets', () => {
    canEdit.value = false;
    render(<UnpricedNotice unpriced={unpriced} onChoose={vi.fn()} />);

    expect(screen.getByRole('alert')).toHaveTextContent(/9 TON/);
    expect(screen.queryByRole('button', { name: /^Choose/ })).toBeNull();
  });

  it('offers the choice for a coin no longer held whose rows still wait', () => {
    // QQZ was airdropped and sent away: no balance, but its rows keep income unknown.
    const onChoose = vi.fn();
    render(<UnpricedNotice unpriced={[]} awaitingCoin={['QQZ']} onChoose={onChoose} />);

    fireEvent.click(screen.getByRole('button', { name: 'Choose the coin for QQZ' }));
    expect(onChoose).toHaveBeenCalledWith('QQZ');
  });

  it('names a held coin and its waiting rows once', () => {
    render(<UnpricedNotice unpriced={unpriced} awaitingCoin={['TON']} onChoose={vi.fn()} />);

    expect(screen.getByRole('alert')).toHaveTextContent(/9 TON, 5 ZZQ —/);
    expect(screen.getAllByRole('button', { name: 'Choose the coin for TON' })).toHaveLength(1);
  });

  it('opens a coin\'s card from its ticker, by click or by keyboard', () => {
    render(<UnpricedNotice unpriced={unpriced} awaitingCoin={['QQZ']} onChoose={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Open the ZZQ card' }));
    expect(openCoinCard).toHaveBeenCalledWith('ZZQ');
    // A real button: Tab reaches it and Enter presses it.
    const qqz = screen.getByRole('button', { name: 'Open the QQZ card' });
    expect(qqz.tagName).toBe('BUTTON');
    expect(qqz).toHaveAttribute('type', 'button');
  });

  it('says nothing when every coin is priced', () => {
    const { container } = render(<UnpricedNotice unpriced={[]} onChoose={vi.fn()} />);

    expect(container).toBeEmptyDOMElement();
  });
});
