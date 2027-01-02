// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Payee } from '@/app/lib/contracts';
import { PayeeLogoDialog } from './PayeeLogoDialog';

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), delete: vi.fn() }));
vi.mock('@/app/lib/api', () => ({ default: api, apiBaseUrl: 'http://api.example.com/api/v1' }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'w-1' }));

const none = { logoUrl: null, website: null };
const payee: Payee = {
  ...none,
  id: 'p-1',
  name: 'Example Aid',
  mode: 'auto',
  category: null,
  defaultCategory: null,
  countryCode: null,
  vatId: null,
  vatIdStatus: null,
  vatIdName: null,
  vatIdCheckedAt: null,
  supplyType: null,
  transactionCount: 1,
  lastSeen: null,
};

const open = (fields: Partial<Payee> = {}) => {
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PayeeLogoDialog payee={{ ...payee, ...fields }} onClose={onClose} />
    </QueryClientProvider>,
  );
  return onClose;
};
const refusal = (status: number) =>
  Object.assign(new Error('refused'), { isAxiosError: true, response: { status, data: {} } });
const pick = (file: File) =>
  fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, {
    target: { files: [file] },
  });

describe('PayeeLogoDialog', () => {
  beforeEach(() => {
    api.get.mockReset().mockResolvedValue({ data: { enabled: false } });
    api.put.mockReset().mockResolvedValue({ data: none });
    api.delete.mockReset().mockResolvedValue({ data: none });
  });

  it('saves the website and closes', async () => {
    const onClose = open();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: ' example.org ' } });
    fireEvent.submit(screen.getByRole('textbox'));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.put).toHaveBeenCalledWith('/payees/p-1/website', { website: 'example.org' });
  });

  it('clears the website with an empty field', async () => {
    const onClose = open({ website: 'example.org' });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '' } });
    fireEvent.submit(screen.getByRole('textbox'));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.put).toHaveBeenCalledWith('/payees/p-1/website', { website: null });
  });

  it('stays open and marks the field when the address is refused', async () => {
    api.put.mockRejectedValue(refusal(400));
    const onClose = open();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'nonsense' } });
    fireEvent.submit(screen.getByRole('textbox'));

    await waitFor(() => expect(screen.getByRole('textbox')).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.getByText(/example\.org/)).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('does not blame the address for another failure', async () => {
    api.put.mockRejectedValue(refusal(500));
    open();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'example.com' } });
    fireEvent.submit(screen.getByRole('textbox'));

    await waitFor(() => expect(screen.getByRole('textbox')).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.queryByText(/example\.org/)).toBeNull();
  });

  it('uploads a picture', async () => {
    open();
    const file = new File(['x'], 'logo.png', { type: 'image/png' });
    pick(file);

    await waitFor(() => expect(api.put).toHaveBeenCalled());
    const [url, form, config] = api.put.mock.calls[0];
    expect(url).toBe('/payees/p-1/logo');
    expect((form as FormData).get('logo')).toBe(file);
    // The client sends JSON unless told otherwise, and the API then finds no file.
    expect(config.headers['Content-Type']).toBe('multipart/form-data');
  });

  it('says what may be uploaded instead of sending anything else', async () => {
    open();
    pick(new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' }));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
  });

  it('removes the picture', async () => {
    open({ logoUrl: '/uploads/payee-logos/a.webp' });
    fireEvent.click(screen.getByText(/remove|убрать/i));

    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/payees/p-1/logo'));
  });

  it('says website icons are off when the server does not fetch them', async () => {
    open();

    expect(await screen.findByText(/off on this server|выключены/i)).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/vendor-icons', expect.anything());
  });

  it('says who loads the icon when the server fetches them', async () => {
    api.get.mockResolvedValue({ data: { enabled: true } });
    open();

    expect(await screen.findByText(/sees the site's address|увидит адрес/i)).toBeInTheDocument();
    expect(screen.queryByText(/off on this server|выключены/i)).toBeNull();
  });

  it('offers no removal without a picture', () => {
    open();
    expect(screen.queryByText(/remove|убрать/i)).toBeNull();
  });
});
