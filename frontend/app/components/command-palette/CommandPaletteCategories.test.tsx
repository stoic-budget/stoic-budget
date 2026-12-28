// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '@/app/test/query-wrapper';

const apiMocks = vi.hoisted(() => ({ get: vi.fn() }));
const appLocale = vi.hoisted(() => ({ current: 'ru' }));

vi.mock('@/app/lib/api', () => ({ default: apiMocks }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/dashboard',
}));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/hooks/usePermissions', () => ({ usePermissions: () => ({ hasPermission: () => true }) }));
vi.mock('next-themes', () => ({ useTheme: () => ({ resolvedTheme: 'light', setTheme: vi.fn() }) }));
vi.mock('@/app/hooks/useAuth', () => ({ useAuth: () => ({ user: null, setUser: vi.fn() }) }));
vi.mock('@/app/i18n', async importOriginal => ({
  ...(await importOriginal<typeof import('@/app/i18n')>()),
  useLocale: () => ({ locale: appLocale.current }),
}));

import CommandPalette from './CommandPalette';
import { closeCommandPalette, openCommandPalette } from './command-palette-store';

/** A system category is stored by its English name; the app shows it in the reader's language. */
const STORED = 'Advertising';
const SHOWN_RU = 'Реклама';
const category = (id: string, name: string, isSystem: boolean) => ({
  id,
  workspaceId: 'ws-1',
  userId: null,
  name,
  type: 'expense',
  parentId: null,
  isSystem,
  source: isSystem ? 'system' : 'user',
  isEnabled: true,
  color: null,
  icon: null,
  stoicClass: null,
  helpsOthers: null,
  taxRelevant: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  parent: null,
  children: [],
});
const CATEGORY = category('cat-ads', STORED, true);
const OWN = category('cat-own', 'ACME Club', false);
/** The user's own category that happens to carry a system name keeps it, as everywhere else. */
const OWN_NAMED_LIKE_SYSTEM = category('cat-own-ads', STORED, false);

const found = (title: string, id: string) => ({
  kind: 'category',
  id,
  title,
  subtitle: null,
  href: '/categories',
  document: null,
  transaction: null,
});

function envelope(data: unknown) {
  return Promise.resolve({ data: { data } });
}

async function search(text: string): Promise<void> {
  renderWithQuery(<CommandPalette onOpenHelp={() => {}} />);
  act(() => openCommandPalette());
  const input = (await screen.findByRole('combobox')) as HTMLInputElement;
  fireEvent.change(input, { target: { value: text } });
  await waitFor(() =>
    expect(apiMocks.get.mock.calls.some(([url]) => url === '/search')).toBe(true),
  );
}

beforeEach(() => {
  appLocale.current = 'ru';
  closeCommandPalette();
  apiMocks.get.mockReset();
});

describe('CommandPalette: categories in the reader\'s language', () => {
  it('shows a found system category under the name the app gives it', async () => {
    apiMocks.get.mockImplementation((url: string) =>
      url === '/search'
        ? envelope({ query: 'adv', results: [found(STORED, CATEGORY.id)] })
        : envelope(url === '/categories' ? [CATEGORY, OWN] : { query: '', results: [] }),
    );
    await search('adv');
    expect(await screen.findByText(SHOWN_RU)).toBeTruthy();
    expect(screen.queryByText(STORED)).toBeNull();
  });

  it('finds a system category by the name the app shows, once', async () => {
    apiMocks.get.mockImplementation((url: string) =>
      envelope(url === '/categories' ? [CATEGORY, OWN] : { query: '', results: [] }),
    );
    await search('рекл');
    expect(await screen.findByText(SHOWN_RU)).toBeTruthy();
    expect(screen.getAllByText(SHOWN_RU)).toHaveLength(1);
    expect(screen.queryByText(OWN.name)).toBeNull();
  });

  it('lists a category the server found and the app also matches only once', async () => {
    apiMocks.get.mockImplementation((url: string) =>
      url === '/search'
        ? envelope({ query: 'рек', results: [found(STORED, CATEGORY.id)] })
        : envelope(url === '/categories' ? [CATEGORY, OWN] : { query: '', results: [] }),
    );
    await search('рек');
    await screen.findByText(SHOWN_RU);
    await waitFor(() =>
      expect(apiMocks.get.mock.calls.some(([url]) => url === '/categories')).toBe(true),
    );
    // The list arrives after the search: the row stays one row.
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(screen.getAllByText(SHOWN_RU)).toHaveLength(1);
  });

  it("keeps the user's own category under its own name, and does not find it translated", async () => {
    apiMocks.get.mockImplementation((url: string) =>
      url === '/search'
        ? envelope({ query: 'adv', results: [found(STORED, OWN_NAMED_LIKE_SYSTEM.id)] })
        : envelope(
            url === '/categories' ? [OWN_NAMED_LIKE_SYSTEM] : { query: '', results: [] },
          ),
    );
    await search('adv');
    await waitFor(() =>
      expect(apiMocks.get.mock.calls.some(([url]) => url === '/categories')).toBe(true),
    );
    expect(await screen.findByText(STORED)).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(SHOWN_RU)).toBeNull());
  });

  it('adds a category matched by its shown name only once the server has answered, below its rows', async () => {
    let answer: (value: unknown) => void = () => {};
    const transaction = {
      ...found('ACME Store', 't-1'),
      kind: 'transaction',
      subtitle: 'Invoice 7',
      transaction: { date: '2026-03-01', amount: -5, currency: 'EUR', account: null },
    };
    apiMocks.get.mockImplementation((url: string) =>
      url === '/search'
        ? new Promise(resolve => {
            answer = resolve;
          })
        : envelope(url === '/categories' ? [CATEGORY] : { query: '', results: [] }),
    );
    await search('рекл');
    await waitFor(() =>
      expect(apiMocks.get.mock.calls.some(([url]) => url === '/categories')).toBe(true),
    );
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(screen.queryByText(SHOWN_RU)).toBeNull();

    act(() => answer({ data: { data: { query: 'рекл', results: [transaction] } } }));
    const options = await waitFor(() => {
      const rows = screen.getAllByRole('option').map(row => row.textContent ?? '');
      expect(rows.some(text => text.includes(SHOWN_RU))).toBe(true);
      return rows;
    });
    const at = (text: string) => options.findIndex(row => row.includes(text));
    expect(at('ACME Store')).toBeLessThan(at(SHOWN_RU));
  });

  it("keeps the user's own category under its stored name when the list fails to load", async () => {
    apiMocks.get.mockImplementation((url: string) =>
      url === '/search'
        ? envelope({ query: 'adv', results: [found(STORED, OWN_NAMED_LIKE_SYSTEM.id)] })
        : url === '/categories'
          ? Promise.reject(new Error('offline'))
          : envelope({ query: '', results: [] }),
    );
    await search('adv');
    expect(await screen.findByText(STORED)).toBeTruthy();
    expect(screen.queryByText(SHOWN_RU)).toBeNull();
  });

  it('leaves an English reader\'s results as they were', async () => {
    appLocale.current = 'en';
    apiMocks.get.mockImplementation((url: string) =>
      url === '/search'
        ? envelope({ query: 'adv', results: [found(STORED, CATEGORY.id)] })
        : envelope(url === '/categories' ? [CATEGORY, OWN] : { query: '', results: [] }),
    );
    await search('adv');
    expect(await screen.findByText(STORED)).toBeTruthy();
    expect(screen.getAllByText(STORED)).toHaveLength(1);
  });
});
