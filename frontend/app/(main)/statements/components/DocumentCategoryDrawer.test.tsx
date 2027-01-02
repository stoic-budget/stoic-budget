// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import toast from 'react-hot-toast';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import apiErrors from '@/app/lib/apiErrors.content';
import { LOCALE_COOKIE_NAME } from '@/app/lib/locale';
import { renderWithQuery } from '@/app/test/query-wrapper';
import { DocumentCategoryDrawer } from './DocumentCategoryDrawer';

const api = vi.hoisted(() => ({
  patch: vi.fn(),
}));

vi.mock('@/app/lib/api', () => ({
  default: { patch: api.patch },
}));

vi.mock('@/app/lib/query-fn-schema', () => ({
  apiQueryDecoded: async () => [
    { id: 'c-food', name: 'Food', isEnabled: true, children: [] },
    { id: 'c-off', name: 'Hidden', isEnabled: false, children: [] },
  ],
}));

vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));

vi.mock('@/app/lib/invalidate-document-lists', () => ({ invalidateDocumentLists: vi.fn() }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

const pick = async (source: string | undefined, onClose = vi.fn()) => {
  renderWithQuery(<DocumentCategoryDrawer target={{ id: 'doc-1', source }} onClose={onClose} />);
  fireEvent.click(await screen.findByRole('button', { name: /Food/ }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
};

const refused = (code: string, message: string, params?: Record<string, number>) => ({
  isAxiosError: true,
  message: 'Request failed with status code 403',
  response: { status: 403, data: { error: { code, message, params } } },
});

const words = (code: string, locale: 'en' | 'ru'): string =>
  (apiErrors.content as unknown as Record<string, { translation: Record<string, string> }>)[code]
    .translation[locale];
const ru = (code: string): string => words(code, 'ru');
const en = (code: string): string => words(code, 'en');

/** A pick the server refuses: the drawer stays open and says so. */
const pickRefused = async () => {
  renderWithQuery(<DocumentCategoryDrawer target={{ id: 'doc-1', source: 'statement' }} onClose={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: /Food/ }));
  await waitFor(() => expect(toast.error).toHaveBeenCalled());
};

describe('DocumentCategoryDrawer', () => {
  beforeEach(() => {
    api.patch.mockReset().mockResolvedValue({ data: {} });
    vi.mocked(toast.error).mockReset();
    vi.mocked(toast.success).mockClear();
  });

  afterEach(() => {
    document.cookie = `${LOCALE_COOKIE_NAME}=; max-age=0`;
  });

  it("says why a pick was refused, in the reader's language", async () => {
    document.cookie = `${LOCALE_COOKIE_NAME}=ru`;
    api.patch.mockRejectedValue(
      refused('STATEMENTS_EDIT_FORBIDDEN', 'Not enough permissions to edit statements'),
    );

    await pickRefused();

    expect(toast.error).toHaveBeenCalledWith(ru('STATEMENTS_EDIT_FORBIDDEN'));
  });

  it("keeps the general message for a refusal it has no words for, never the server's English", async () => {
    api.patch.mockRejectedValue(refused('SOMETHING_NEW', 'Internal wording'));

    await pickRefused();

    expect(vi.mocked(toast.error).mock.calls[0][0]).not.toMatch(/Internal wording|status code/);
  });

  it('lists only enabled categories', async () => {
    renderWithQuery(<DocumentCategoryDrawer target={{ id: 'doc-1' }} onClose={vi.fn()} />);
    expect(await screen.findByRole('button', { name: /Food/ })).toBeInTheDocument();
    expect(screen.queryByText('Hidden')).toBeNull();
  });

  it('saves a statement category on the stored file', async () => {
    await pick('statement');
    expect(api.patch).toHaveBeenCalledWith('/storage/files/doc-1/category', {
      categoryId: 'c-food',
    });
  });

  it('saves a scan category into the receipt parsed data', async () => {
    await pick('scan');
    expect(api.patch).toHaveBeenCalledWith('/receipts/doc-1', {
      parsedData: { categoryId: 'c-food', category: 'Food' },
    });
  });

  it('says why the server refused the category, and stays open', async () => {
    api.patch.mockRejectedValue(
      refused('TAX_LOCKED', 'The transaction is on a filed tax return', { count: 1 }),
    );
    const onClose = vi.fn();
    renderWithQuery(
      <DocumentCategoryDrawer target={{ id: 'doc-1', source: 'scan' }} onClose={onClose} />,
    );
    fireEvent.click(await screen.findByRole('button', { name: /Food/ }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(en('TAX_LOCKED').replace('{{count}}', '1')),
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
