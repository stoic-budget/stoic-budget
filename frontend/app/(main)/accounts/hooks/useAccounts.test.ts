import { describe, expect, it } from 'vitest';
import { walletItem } from '@/app/test/fixtures/contracts';
import {
  accountToForm,
  emptyAccountForm,
  limitRefused,
  openingRefused,
  toPayload,
} from './useAccounts';

describe('account form', () => {
  it('shows a debt as the positive amount owed', () => {
    const card = walletItem({ id: 'w-card', name: 'ACME Card', type: 'credit_card', initialBalance: '-250.00' });
    expect(accountToForm(card).openingBalance).toBe('250');
  });

  it('leaves a zero opening balance empty', () => {
    expect(accountToForm(walletItem({ id: 'w-1', name: 'Everyday' })).openingBalance).toBe('');
    expect(emptyAccountForm('EUR')).toMatchObject({ type: 'checking', currency: 'EUR' });
  });

  it('opens a cached account without the setting as counted, so saving keeps it counted', () => {
    const { includeInNetWorth: _missing, ...cached } = walletItem({ id: 'w-1', name: 'Everyday' });
    expect(accountToForm(cached as ReturnType<typeof walletItem>).includeInNetWorth).toBe(true);
    const heldForAFriend = walletItem({ id: 'w-2', name: 'Held', includeInNetWorth: false });
    expect(accountToForm(heldForAFriend).includeInNetWorth).toBe(false);
  });

  it('puts a card limit in the form as typed, and none for a card without one', () => {
    const card = walletItem({ id: 'w-card', name: 'ACME Card', type: 'credit_card', creditLimit: '5000.50' });
    expect(accountToForm(card).creditLimit).toBe('5000.5');
    expect(accountToForm({ ...card, creditLimit: null }).creditLimit).toBe('');
    expect(emptyAccountForm('EUR').creditLimit).toBe('');
  });
});

describe('a stored figure finer than its currency', () => {
  const stored = walletItem({
    id: 'w-yen',
    name: 'ACME Yen Card',
    type: 'credit_card',
    currency: 'JPY',
    initialBalance: '-1500.50',
    creditLimit: '90000.505',
  });
  const renamed = { ...accountToForm(stored), name: 'Renamed' };

  it('is left out of a save that does not touch it, so it is not rewritten', () => {
    const payload = toPayload(renamed);
    expect(payload.name).toBe('Renamed');
    expect(payload).not.toHaveProperty('initialBalance');
    expect(payload).not.toHaveProperty('creditLimit');
    expect(openingRefused(renamed)).toBe(false);
    expect(limitRefused(renamed)).toBe(false);
  });

  it('is read again once the figure, its currency or its sign changes', () => {
    expect(openingRefused({ ...renamed, openingBalance: '1500.25' })).toBe(true);
    expect(openingRefused({ ...renamed, currency: 'CLP' })).toBe(true);
    expect(openingRefused({ ...renamed, type: 'checking' })).toBe(true);
    expect(limitRefused({ ...renamed, creditLimit: '90000.255' })).toBe(true);
    expect(toPayload({ ...renamed, openingBalance: '2000' }).initialBalance).toBe(-2000);
    expect(toPayload({ ...renamed, creditLimit: '' }).creditLimit).toBeNull();
    expect(toPayload({ ...renamed, type: 'checking' }).creditLimit).toBeNull();
  });
});

describe('toPayload', () => {
  it('sends the opening balance as typed, thousands separators and all', () => {
    const form = { ...emptyAccountForm('EUR'), type: 'checking' as const, name: 'ACME Bank' };

    expect(toPayload({ ...form, openingBalance: '1 500' }).initialBalance).toBe(1500);
    expect(toPayload({ ...form, openingBalance: '1.500,50' }).initialBalance).toBe(1500.5);
    expect(toPayload({ ...form, type: 'loan', openingBalance: '2 000' }).initialBalance).toBe(-2000);
  });
});
