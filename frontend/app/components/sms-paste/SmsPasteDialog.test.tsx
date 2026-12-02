import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SmsTransactions } from '@/app/lib/contracts';
import { renderWithQuery } from '@/app/test/query-wrapper';
import { SmsPasteDialog } from './SmsPasteDialog';

const api = vi.hoisted(() => ({ create: vi.fn(), undo: vi.fn() }));
vi.mock('@/app/lib/sms-paste-api', () => ({ smsPasteApi: api, pasteKey: () => 'key-1' }));
vi.mock('@/app/components/demo/DemoNotice', () => ({ DemoNotice: () => null }));
vi.mock('@/app/lib/invalidate-document-lists', () => ({ invalidateFinancialData: vi.fn() }));
vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));
// Every label reads as its own key path, so the test sees which one is shown.
vi.mock('@/app/i18n', () => {
  const label = (path: string): unknown =>
    new Proxy({ value: path }, {
      get: (target, key) => (key === 'value' ? target.value : label(`${path}.${String(key)}`)),
    });
  return { useIntlayer: () => label('t'), useLocale: () => ({ locale: 'en' }) };
});

// Invented messages and an invented shop.
const MESSAGE = 'Rs.450.00 debited from A/c XX0001 on 29-11-26 at ACME Store';
const ANSWER: SmsTransactions = {
  created: [
    {
      index: 0,
      statementId: 'statement-1',
      transactionId: 'row-1',
      amount: 450,
      currency: 'INR',
      direction: 'debit',
      date: '2026-11-29',
      merchant: 'ACME Store',
      repeatsBankRow: false,
      walletId: 'card-1',
      walletName: 'Everyday card',
      categoryName: 'Groceries',
    },
  ],
  skipped: [{ index: 1, reason: 'otp' }],
};

const open = (initialText = '') =>
  renderWithQuery(<SmsPasteDialog open initialText={initialText} onClose={vi.fn()} />);

describe('SmsPasteDialog', () => {
  beforeEach(() => {
    api.create.mockReset().mockResolvedValue(ANSWER);
    api.undo.mockReset().mockResolvedValue(undefined);
  });

  it('adds the pasted messages and shows what became a row and what did not', async () => {
    open(MESSAGE);
    fireEvent.click(screen.getByRole('button', { name: 't.add' }));

    expect(await screen.findByText('ACME Store')).toBeTruthy();
    expect(api.create).toHaveBeenCalledWith(MESSAGE, expect.any(String));
    expect(screen.getByText(/Everyday card · Groceries$/).textContent).toMatch(/29/);
    expect(screen.getByText(/t\.message 2: t\.reasons\.otp/)).toBeTruthy();
  });

  it('does not send an empty paste', () => {
    open();
    expect((screen.getByRole('button', { name: 't.add' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('takes the added rows back on undo', async () => {
    open(MESSAGE);
    fireEvent.click(screen.getByRole('button', { name: 't.add' }));
    fireEvent.click(await screen.findByRole('button', { name: 't.undo' }));

    await waitFor(() => expect(api.undo).toHaveBeenCalledWith('statement-1'));
    expect(await screen.findByRole('button', { name: 't.add' })).toBeTruthy();
  });

  it('takes back on a second undo only what the first left', async () => {
    const second = { ...ANSWER.created[0], index: 1, statementId: 'statement-2', transactionId: 'row-2', merchant: 'Example Books' };
    api.create.mockResolvedValue({ created: [ANSWER.created[0], second], skipped: [] });
    api.undo.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('offline'));
    open(MESSAGE);
    fireEvent.click(screen.getByRole('button', { name: 't.add' }));
    fireEvent.click(await screen.findByRole('button', { name: 't.undo' }));

    await screen.findByRole('alert');
    expect(screen.queryByText('ACME Store')).toBeNull();
    expect(screen.getByText('Example Books')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 't.undo' }));
    await waitFor(() => expect(api.undo).toHaveBeenLastCalledWith('statement-2'));
    expect(api.undo.mock.calls.map(call => call[0])).toEqual(['statement-1', 'statement-2', 'statement-2']);
  });

  it('cannot be closed while it saves', async () => {
    let finish: (answer: SmsTransactions) => void = () => {};
    api.create.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const onClose = vi.fn();
    renderWithQuery(<SmsPasteDialog open initialText={MESSAGE} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 't.add' }));
    await waitFor(() => expect(api.create).toHaveBeenCalled());
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /cancel/i })).toBeNull();
    finish(ANSWER);
    expect(await screen.findByText('ACME Store')).toBeTruthy();
  });
});
