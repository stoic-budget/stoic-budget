// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import type React from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { WalletType } from '@/app/lib/contracts';
import { walletItem } from '@/app/test/fixtures/contracts';
import { accountToForm, emptyAccountForm } from '../hooks/useAccounts';
import { AccountFormDrawer } from './AccountFormDrawer';

const phone = vi.hoisted(() => ({ on: false }));
vi.mock('@/app/hooks/useIsMobile', () => ({ useIsMobile: () => phone.on }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/components/transactions/hooks/useWorkspaceMembers', () => ({
  useWorkspaceMembers: () => [],
}));
vi.mock('@/app/components/receipts/components/CurrencyDrawer', () => ({
  CurrencyDrawer: () => null,
}));
vi.mock('@/app/hooks/useCurrencyPickerState', () => ({
  useCurrencyPickerState: () => ({ selectedCurrencyItem: null, setCurrencyDrawerOpen: () => {} }),
}));
vi.mock('@/app/components/ui/drawer-shell', () => ({
  DrawerShell: ({ isOpen, children }: { isOpen: boolean; children: React.ReactNode }) =>
    isOpen ? <div role="dialog">{children}</div> : null,
}));
vi.mock('@/app/i18n', async () => {
  const { autoDictionary, value } = await import(
    '@/app/components/dashboard/__tests__/intlayer-mock'
  );
  return {
    useLocale: () => ({ locale: 'en' }),
    useIntlayer: () =>
      autoDictionary({
        typeLabel: value('Type'),
        typeChecking: value('Checking'),
        typeCreditCard: value('Credit card'),
        typeLoan: value('Loan'),
        loanTermsDropped: value('Saving deletes the loan terms'),
        openingInvalid: value('Enter an amount, such as 1 500 or 1500.50'),
        save: value('Save'),
      }),
  };
});

const drawer = (type: WalletType, editing: boolean) =>
  render(
    <AccountFormDrawer
      open
      editing={editing}
      initial={{ ...emptyAccountForm('USD'), type, name: 'ACME Bank - Car loan' }}
      saving={false}
      onClose={() => {}}
      onSave={() => {}}
    />,
  );

const pickType = (name: string) => {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Type' }));
  fireEvent.click(screen.getByRole('option', { name }));
};

describe('AccountFormDrawer', () => {
  it('warns that a loan turned into an everyday account loses its loan terms', () => {
    drawer('loan', true);
    expect(screen.queryByText('Saving deletes the loan terms')).toBeNull();

    // From one debt type to another the terms stay.
    pickType('Credit card');
    expect(screen.queryByText('Saving deletes the loan terms')).toBeNull();

    pickType('Checking');
    expect(screen.getByRole('note')).toHaveTextContent('Saving deletes the loan terms');

    pickType('Loan');
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('says nothing for a new account or one that never was a debt', () => {
    drawer('loan', false);
    pickType('Checking');
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('saves a rename of a yen account whose stored balance has a fraction', () => {
    const stored = walletItem({ id: 'w-yen', name: 'ACME Yen', currency: 'JPY', initialBalance: '1500.50' });
    render(
      <AccountFormDrawer
        open
        editing
        initial={accountToForm(stored)}
        saving={false}
        onClose={() => {}}
        onSave={() => {}}
      />,
    );
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('refuses to save an opening balance it cannot read, and saves one it can', () => {
    const onSave = vi.fn();
    render(
      <AccountFormDrawer
        open
        editing={false}
        initial={{ ...emptyAccountForm('USD'), type: 'checking', name: 'ACME Bank - Main' }}
        saving={false}
        onClose={() => {}}
        onSave={onSave}
      />,
    );
    const opening = document.getElementById('account-opening') as HTMLInputElement;
    const save = screen.getByRole('button', { name: 'Save' });

    fireEvent.change(opening, { target: { value: '0.125' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Enter an amount');
    expect(save).toBeDisabled();

    fireEvent.change(opening, { target: { value: '1 500' } });
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(save);
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ openingBalance: '1 500' }));
  });

  it('draws each type with its icon in the list', () => {
    drawer('checking', false);
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Type' }));

    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(7);
    expect(options.every(option => option.querySelector('svg'))).toBe(true);
  });

  it('leaves the list to the phone, as plain text', () => {
    phone.on = true;
    drawer('checking', false);
    const select = screen.getByRole('combobox', { name: 'Type' });

    expect(select.tagName).toBe('SELECT');
    expect(select.querySelectorAll('option')).toHaveLength(7);
    expect(select.querySelector('option *')).toBeNull();
    phone.on = false;
  });
});
