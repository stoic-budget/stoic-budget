import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/app/lib/api', () => ({ __esModule: true, default: { post: vi.fn() } }));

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
    backToLogin: 'Back to sign in',
    genericError: { value: 'Something went wrong' },
  }),
}));

vi.mock('@/app/components/AuthLanguageSwitcher', () => ({
  AuthLanguageSwitcher: () => <div data-testid="auth-language-switcher" />,
}));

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
});
