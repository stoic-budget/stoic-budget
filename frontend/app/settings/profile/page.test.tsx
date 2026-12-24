import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { currentUser } from '@/app/test/fixtures/contracts';
import { createTestQueryClient } from '@/app/test/query-wrapper';

const apiPatch = vi.hoisted(() => vi.fn());
const apiGet = vi.hoisted(() => vi.fn());
const apiPost = vi.hoisted(() => vi.fn());
const routerPush = vi.hoisted(() => vi.fn());
const routerReplace = vi.hoisted(() => vi.fn());
const searchParams = vi.hoisted(() => ({ current: new URLSearchParams() }));
const setUser = vi.hoisted(() => vi.fn());
const forgetSession = vi.hoisted(() => vi.fn());
const authUser = vi.hoisted(() => ({
  id: 'user-1',
  email: 'member-1@example.com',
  name: 'Member One',
  timeZone: '',
  lastLogin: '2026-01-01T00:00:00.000Z',
  avatarUrl: '/api/v1/users/avatars/member-1.png',
}));
const i18nContent = vi.hoisted(() => {
  const createI18nProxy = (path: string[] = []) =>
    new Proxy(
      {},
      {
        get: (_target, prop) => {
          if (prop === 'value') return path.join('.');
          // A node rendered as a child (`{t.x}`, as intlayer allows) reads as its path.
          if (prop === Symbol.iterator) return () => [path.join('.')][Symbol.iterator]();
          return createI18nProxy([...path, String(prop)]);
        },
      },
    );

  return createI18nProxy();
});

vi.mock('@/app/lib/api', () => ({
  default: {
    patch: apiPatch,
    get: apiGet,
    post: apiPost,
  },
}));

vi.mock('@/app/hooks/useAuth', () => ({
  useAuth: () => ({
    loading: false,
    forgetSession,
    setUser,
    user: authUser,
  }),
}));

vi.mock('@/app/hooks/usePermissions', () => ({
  usePermissions: () => ({ hasPermission: () => true }),
}));

vi.mock('@/app/contexts/WorkspaceContext', () => ({
  useWorkspace: () => ({
    currentWorkspace: { id: 'workspace-1' },
    loading: false,
  }),
}));

vi.mock('@/app/i18n', () => ({
  useIntlayer: () => i18nContent,
  useLocale: () => ({ locale: 'ru', availableLocales: ['ru', 'en'], setLocale: vi.fn() }),
}));

// Настоящий список — 418 зон, и отрисовка стольких кнопок в jsdom уходит за
// таймаут. Проверяется проводка ярлыка, а не полнота списка от ICU.
vi.mock('@/app/settings/profile/profileHelpers', async importOriginal => ({
  ...(await importOriginal<typeof import('@/app/settings/profile/profileHelpers')>()),
  resolveTimeZoneOptions: () => ['UTC', 'Europe/Berlin', 'Asia/Tokyo'],
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: routerPush, replace: routerReplace }),
  usePathname: () => '/settings/profile',
  useSearchParams: () => searchParams.current,
}));

import ProfileSettingsPage from './page';

const flushPromises = () => new Promise(resolve => setTimeout(resolve, 0));

// Unmounted after each test, or a drawer left open in its portal leaks into the next.
const mounted: ReturnType<typeof createRoot>[] = [];

async function renderPage(): Promise<HTMLDivElement> {
  const container = document.createElement('div');
  const root = createRoot(container);
  mounted.push(root);

  await act(async () => {
    // As in providers.tsx: the update section reads through React Query, and
    // the date pickers need their localization context.
    root.render(
      <QueryClientProvider client={createTestQueryClient()}>
        <LocalizationProvider dateAdapter={AdapterDateFns}>
          <ProfileSettingsPage />
        </LocalizationProvider>
      </QueryClientProvider>,
    );
  });
  await act(async () => {
    await flushPromises();
  });
  return container;
}

const findButton = (container: HTMLElement, text: string): HTMLButtonElement | undefined =>
  Array.from(container.querySelectorAll('button')).find(button =>
    button.textContent?.includes(text),
  ) as HTMLButtonElement | undefined;

/** Object-shaped answers for the sections that check them against their contracts. */
const SETTINGS_RESPONSES: Record<string, unknown> = {
  '/backups/config': null,
  '/telegram/reports': { data: [], total: 0, page: 1, limit: 20 },
  '/telegram/connection': { connected: false, inThisWorkspace: false },
  '/settings/notifications/telegram': {
    connected: false,
    status: 'disconnected',
    source: 'disabled',
    settings: { timeoutMs: 10000, botTokenConfigured: false, sharedBot: false },
  },
};

// The whole settings page renders in each test: ~0.5 s alone, past 5 s when every
// core is busy with other files, so this file gets more room than the default.
describe('ProfileSettingsPage', { timeout: 15_000 }, () => {
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    window.history.replaceState(null, '', '/settings/profile');
    searchParams.current = new URLSearchParams();
    apiPatch.mockReset();
    apiGet.mockReset();
    apiPost.mockReset();
    routerPush.mockReset();
    routerReplace.mockReset();
    setUser.mockReset();
    // Every tab fetches something on mount; an empty list keeps the sections rendering.
    apiGet.mockImplementation(async (url: string) => ({
      data: SETTINGS_RESPONSES[url] ?? [],
    }));
    vi.restoreAllMocks();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });

  afterEach(() => {
    act(() => {
      for (const root of mounted.splice(0)) root.unmount();
    });
  });

  it('disables profile save button when there are no changes and shows unsaved state after edits', async () => {
    const container = await renderPage();

    const submitButton = container.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(submitButton).toBeTruthy();
    expect(submitButton.disabled).toBe(true);

    const nameInput = container.querySelector('#profile-name') as HTMLInputElement;
    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        'value',
      )?.set;
      setValue?.call(nameInput, 'Member One Updated');
      nameInput.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const updatedSubmitButton = container.querySelector(
      'button[type="submit"]',
    ) as HTMLButtonElement;
    expect(updatedSubmitButton.disabled).toBe(false);
    expect(container.textContent).toContain('profileCard.unsavedChanges');
  });

  it('names time zones in the interface language once the drawer is open', async () => {
    const container = await renderPage();

    const trigger = container.querySelector(
      '[data-testid="profile-timezone-trigger"]',
    ) as HTMLButtonElement;
    expect(trigger).toBeTruthy();
    // Ящик уезжает в портал, поэтому его кнопки ищутся в body, а не в контейнере.
    // Пока он закрыт, зоны не называются — ни одной кнопки зоны в документе нет.
    expect(findButton(document.body, 'Europe/Berlin')).toBeUndefined();

    await act(async () => {
      trigger.click();
    });
    await act(async () => {
      await flushPromises();
    });

    const berlin = findButton(document.body, 'Europe/Berlin');
    expect(berlin).toBeTruthy();
    // Локаль в моке — ru, поэтому и название зоны обязано быть русским.
    expect(berlin?.textContent).toContain('Центральная Европа');
  });

  it('renders the seven tabs and switches tab through the URL', async () => {
    const container = await renderPage();

    const tabs = container.querySelectorAll('[role="tab"]');
    expect(tabs).toHaveLength(7);
    expect(container.textContent).toContain('tabs.general');

    const securityTab = findButton(container, 'tabs.security');
    expect(securityTab).toBeTruthy();
    await act(async () => {
      securityTab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(window.location.search).toBe('?tab=security');
    expect(container.textContent).toContain('emailCard.title');
    expect(routerReplace).not.toHaveBeenCalled();
  });

  it('translates legacy hash anchors into tab and section params', async () => {
    window.history.replaceState(null, '', '/settings/profile#sessions');

    const container = await renderPage();

    expect(window.location.search).toBe('?tab=security&section=sessions');
    expect(window.location.hash).toBe('');
    expect(container.textContent).toContain('sessionsCard.logoutAllButton');
  });

  it('asks confirmation before logging out all sessions', async () => {
    searchParams.current = new URLSearchParams('tab=security&section=sessions');
    (window.confirm as unknown as ReturnType<typeof vi.fn>).mockReturnValue(false);

    const container = await renderPage();

    expect(apiGet).toHaveBeenCalledWith('/auth/sessions', expect.anything());
    const logoutAllButton = findButton(container, 'sessionsCard.logoutAllButton');
    expect(logoutAllButton).toBeTruthy();

    await act(async () => {
      logoutAllButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(window.confirm).toHaveBeenCalled();
    expect(apiPost).not.toHaveBeenCalledWith('/auth/logout-all');
  });

  it('with passkeys, logs out everywhere through the passkey step, not a plain confirm', async () => {
    searchParams.current = new URLSearchParams('tab=security&section=sessions');
    const laptop = {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Work laptop',
      deviceType: 'multiDevice',
      backedUp: true,
      createdAt: '2026-10-01T09:00:00.000Z',
      lastUsedAt: null,
    };
    apiGet.mockImplementation(async (url: string) => ({
      data: url === '/auth/passkeys' ? [laptop] : (SETTINGS_RESPONSES[url] ?? []),
    }));
    apiPost.mockResolvedValue({ data: { message: 'ok' } });

    const container = await renderPage();
    await act(async () => {
      findButton(container, 'sessionsCard.logoutAllButton')?.click();
    });
    await act(async () => {
      await flushPromises();
    });

    expect(window.confirm).not.toHaveBeenCalled();
    const dialog = document.body.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).toContain('Work laptop');
    // Nothing ticked: the same request as before, without a body.
    await act(async () => {
      findButton(dialog, 'sessionsCard.logoutAllButton')?.click();
    });
    await act(async () => {
      await flushPromises();
    });
    expect(apiPost).toHaveBeenCalledWith('/auth/logout-all');
    expect(forgetSession).toHaveBeenCalled();
    expect(routerPush).toHaveBeenCalledWith('/login');
  });

  it('sends the shown passkeys and the password when removal is ticked', async () => {
    searchParams.current = new URLSearchParams('tab=security&section=sessions');
    const laptop = {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Work laptop',
      deviceType: 'singleDevice',
      backedUp: false,
      createdAt: '2026-10-01T09:00:00.000Z',
      lastUsedAt: null,
    };
    apiGet.mockImplementation(async (url: string) => ({
      data: url === '/auth/passkeys' ? [laptop] : (SETTINGS_RESPONSES[url] ?? []),
    }));
    apiPost.mockResolvedValue({ data: { message: 'ok' } });

    const container = await renderPage();
    await act(async () => {
      findButton(container, 'sessionsCard.logoutAllButton')?.click();
    });
    const dialog = document.body.querySelector('[role="dialog"]') as HTMLElement;
    await act(async () => {
      (dialog.querySelector('#remove-passkeys') as HTMLInputElement).click();
    });
    const password = dialog.querySelector('#logout-all-password') as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set?.call(
        password,
        'secret',
      );
      password.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      findButton(dialog, 'sessionsCard.logoutAllButton')?.click();
    });
    await act(async () => {
      await flushPromises();
    });

    expect(apiPost).toHaveBeenCalledWith('/auth/logout-all', {
      removePasskeyIds: [laptop.id],
      password: 'secret',
    });
    expect(routerPush).toHaveBeenCalledWith('/login');
  });

  it('asks confirmation before password update', async () => {
    searchParams.current = new URLSearchParams('tab=security&section=password');
    (window.confirm as unknown as ReturnType<typeof vi.fn>).mockReturnValue(false);

    const container = await renderPage();

    const currentInput = container.querySelector('#password-current') as HTMLInputElement;
    const nextInput = container.querySelector('#password-next') as HTMLInputElement;
    const confirmInput = container.querySelector('#password-confirm') as HTMLInputElement;
    const form = confirmInput.closest('form') as HTMLFormElement;

    await act(async () => {
      currentInput.value = 'old-pass-123';
      currentInput.dispatchEvent(new Event('change', { bubbles: true }));
      nextInput.value = 'new-pass-123';
      nextInput.dispatchEvent(new Event('change', { bubbles: true }));
      confirmInput.value = 'new-pass-123';
      confirmInput.dispatchEvent(new Event('change', { bubbles: true }));
    });

    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(window.confirm).toHaveBeenCalled();
    expect(apiPatch).not.toHaveBeenCalledWith('/users/me/password', expect.anything());
  });

  it('renders appearance settings and saves the theme picked from the dropdown', async () => {
    apiPatch.mockResolvedValue({
      data: {
        user: currentUser({ themePreference: 'light' }),
        message: 'Theme updated',
      },
    });

    const container = await renderPage();

    expect(container.textContent).toContain('appearanceCard.themeLabel');

    // The theme is a dropdown (Dark by default): open it, then pick Light from the menu.
    const themeSelect = container.querySelector(
      '[role="combobox"][aria-label="appearanceCard.themeLabel"]',
    ) as HTMLElement;
    expect(themeSelect).toBeTruthy();
    await act(async () => {
      themeSelect.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });
    const lightOption = Array.from(document.querySelectorAll('[role="option"]')).find(
      option => option.textContent === 'appearanceCard.light',
    ) as HTMLElement;
    expect(lightOption).toBeTruthy();

    await act(async () => {
      lightOption.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flushPromises();
    });

    expect(apiPatch).toHaveBeenCalledWith('/users/me/preferences', {
      themePreference: 'light',
    });
    expect(setUser).toHaveBeenCalledWith(expect.objectContaining({ themePreference: 'light' }));
  });

  it('does not render the active theme block in appearance settings', async () => {
    const container = await renderPage();

    expect(container.textContent).not.toContain('appearanceCard.active');
  });

  it('embeds the Telegram panel in the notifications tab', async () => {
    searchParams.current = new URLSearchParams('tab=notifications');

    const container = await renderPage();

    expect(container.textContent).toContain('connect.title');
    expect(apiGet).toHaveBeenCalledWith('/telegram/reports');
    expect(apiGet).toHaveBeenCalledWith('/notifications/preferences', expect.anything());
  });
});
