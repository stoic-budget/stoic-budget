import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const apiPost = vi.hoisted(() => vi.fn());
const apiGet = vi.hoisted(() => vi.fn());

vi.mock('@/app/lib/api', () => ({
  __esModule: true,
  default: {
    get: apiGet,
    post: apiPost,
  },
}));

vi.mock('@/app/i18n', () => ({
  useLocale: () => ({ locale: 'en' }),
  useIntlayer: () => ({
    title: 'Create an account',
    closedTitle: 'Registration is closed',
    closedBody: 'By invitation only',
    // AuthHero reads its own `authHero` dictionary through the same mock.
    features: {},
    fullNameLabel: 'Full name',
    emailLabel: 'Email localized',
    passwordLabel: 'Password',
    passwordHelper: Object.assign(['At least 8 characters'], { value: 'At least 8 characters' }),
    companyLabel: 'Company (optional)',
    showPassword: { value: 'Show password' },
    hidePassword: { value: 'Hide password' },
    submit: 'Sign up',
    haveAccountPrompt: 'Already have an account?',
    logIn: 'Log in',
    registerFailed: { value: 'Failed to sign up. Please try again.' },
    inviteLoadFailed: { value: 'Failed to load invitation.' },
    nameRequired: Object.assign(['Enter your name'], { value: 'Enter your name' }),
  }),
}));

vi.mock('@/app/components/AuthLanguageSwitcher', () => ({
  AuthLanguageSwitcher: () => <div data-testid="auth-language-switcher" />,
}));

// Signed out here: the redirect for a signed-in visitor has its own test.
vi.mock('../hooks/useRedirectIfSignedIn', () => ({ useRedirectIfSignedIn: () => undefined }));

vi.mock('next/navigation', () => ({
  useSearchParams: () => ({
    get: () => null,
  }),
}));

// Imported once at collection: a dynamic import inside a test spends its
// timeout on the module graph and, timing out, renders into the next test.
import RegisterPage from './page';

describe('RegisterPage validation', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    apiPost.mockReset();
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('says sign-up is closed instead of showing a form nobody can send', async () => {
    apiGet.mockResolvedValueOnce({ data: { open: false } });
    await act(async () => {
      root.render(<RegisterPage />);
    });

    expect(apiGet).toHaveBeenCalledWith('/auth/registration', expect.anything());
    expect(container.textContent).toContain('Registration is closed');
    expect(container.querySelector('form')).toBeNull();
  });

  it('does not submit when password is shorter than 8 characters', async () => {
    await act(async () => {
      root.render(<RegisterPage />);
      await Promise.resolve();
    });

    expect(container.querySelector('form')?.getAttribute('method')).toBe('post');
    const nameInput = container.querySelector('input[name="name"]') as HTMLInputElement | null;
    const emailInput = container.querySelector('input[name="email"]') as HTMLInputElement | null;
    const passwordInput = container.querySelector(
      'input[name="password"]',
    ) as HTMLInputElement | null;
    const submitButton = Array.from(container.querySelectorAll('button')).find(button =>
      button.textContent?.includes('Sign up'),
    ) as HTMLButtonElement | undefined;

    expect(nameInput).toBeTruthy();
    expect(emailInput).toBeTruthy();
    expect(passwordInput).toBeTruthy();
    expect(submitButton).toBeTruthy();
    expect(container.textContent).toContain('Email localized');

    if (!(nameInput && emailInput && passwordInput && submitButton)) {
      throw new Error('Register form controls were not rendered');
    }

    const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )?.set;

    if (!nativeInputValueSetter) {
      throw new Error('Failed to resolve native input value setter');
    }

    await act(async () => {
      nativeInputValueSetter.call(nameInput, 'Demo User');
      nameInput.dispatchEvent(new Event('input', { bubbles: true }));
      nativeInputValueSetter.call(emailInput, 'demo@example.com');
      emailInput.dispatchEvent(new Event('input', { bubbles: true }));
      nativeInputValueSetter.call(passwordInput, 'short');
      passwordInput.dispatchEvent(new Event('input', { bubbles: true }));
      submitButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(apiPost).not.toHaveBeenCalled();
    expect(container.textContent).toContain('At least 8 characters');
  });

  it('refuses a name of spaces only and says so under the name field (#1786)', async () => {
    await act(async () => {
      root.render(<RegisterPage />);
      await Promise.resolve();
    });
    const field = (name: string) =>
      container.querySelector(`input[name="${name}"]`) as HTMLInputElement;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    const submitButton = Array.from(container.querySelectorAll('button')).find(button =>
      button.textContent?.includes('Sign up'),
    );
    if (!(setValue && submitButton)) throw new Error('Register form controls were not rendered');

    expect(field('name').maxLength).toBe(120);
    await act(async () => {
      for (const [name, value] of [
        ['name', '   '],
        ['email', 'member-1@example.com'],
        ['password', 'long-enough-password'],
      ]) {
        setValue.call(field(name), value);
        field(name).dispatchEvent(new Event('input', { bubbles: true }));
      }
      submitButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(apiPost).not.toHaveBeenCalled();
    expect(container.querySelector('#name-error')?.textContent).toBe('Enter your name');
    expect(field('name').getAttribute('aria-invalid')).toBe('true');
  });
});
