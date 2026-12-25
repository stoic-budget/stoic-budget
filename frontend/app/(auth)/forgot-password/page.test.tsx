import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ post: vi.fn() }));

vi.mock('@/app/lib/api', () => ({ __esModule: true, default: { post: mocks.post } }));

vi.mock('@/app/i18n', () => ({
  useLocale: () => ({ locale: 'en' }),
  useIntlayer: () => ({
    // AuthHero reads its own `authHero` dictionary through the same mock.
    features: {},
    title: 'Forgot your password?',
    subtitle: 'We will send a link',
    emailLabel: 'Email',
    submit: 'Send link',
    sending: 'Sending',
    sent: 'Check your inbox',
    noMailServer: 'This server has no e-mail of its own set up',
    backToLogin: 'Back to sign in',
    genericError: { value: 'Something went wrong' },
  }),
}));

vi.mock('@/app/components/AuthLanguageSwitcher', () => ({
  AuthLanguageSwitcher: () => <div data-testid="auth-language-switcher" />,
}));

import { apiResponse } from '@/app/test/api-response';
import ForgotPasswordPage from './page';

describe('ForgotPasswordPage', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('posts the form, so a send before hydration keeps the address out of the URL', async () => {
    await act(async () => {
      root.render(<ForgotPasswordPage />);
    });

    expect(container.querySelector('input[name="email"]')).not.toBeNull();
    expect(container.querySelector('form')?.getAttribute('method')).toBe('post');
  });

  /** Sends the form, with the server answering whether it has mail set up. */
  const submitWith = async (serverSendsMail: boolean) => {
    mocks.post.mockResolvedValue(apiResponse({ serverSendsMail, message: 'Server sentence' }));
    await act(async () => {
      root.render(<ForgotPasswordPage />);
    });
    await act(async () => {
      container.querySelector('form')?.dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      );
    });
    return container.querySelector('[role="status"]');
  };

  it('says to check the inbox when the server sends mail', async () => {
    const notice = await submitWith(true);

    expect(notice?.textContent).toBe('Check your inbox');
  });

  // #1782: no promise of a mail that a server without mail cannot send.
  it('says the server has no e-mail of its own when it has no mail set up', async () => {
    const notice = await submitWith(false);

    expect(notice?.textContent).toBe('This server has no e-mail of its own set up');
    expect(notice?.textContent).not.toContain('inbox');
    expect(notice?.querySelector('svg')).toBeNull();
  });
});
