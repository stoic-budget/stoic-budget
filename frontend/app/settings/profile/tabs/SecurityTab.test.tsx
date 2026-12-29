// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from '@/app/hooks/useAuth';
import { apiResponse } from '@/app/test/api-response';
import { currentUser } from '@/app/test/fixtures/contracts';

const apiPatch = vi.hoisted(() => vi.fn());
// Labels resolve to their key path, so the message shown names the key it came from.
const i18nContent = vi.hoisted(() => {
  const textProxy = (path: string[] = []): unknown =>
    new Proxy(
      {},
      {
        get: (_target, prop) =>
          prop === 'value' ? path.join('.') : textProxy([...path, String(prop)]),
      },
    );
  return textProxy();
});

vi.mock('@/app/lib/api', () => ({ default: { patch: apiPatch } }));
vi.mock('@/app/i18n', () => ({ useIntlayer: () => i18nContent }));
vi.mock('@/app/lib/user-format-store', () => ({ useUserFormat: () => ({ preferences: {} }) }));
// Only the e-mail card is under test: the other cards and their requests stay out.
vi.mock('@/app/settings/profile/hooks/usePasswordForm', () => ({
  usePasswordForm: () => ({ passwords: {} }),
}));
vi.mock('@/app/settings/profile/hooks/useSetPassword', () => ({
  useSetPassword: () => ({ done: false }),
}));
vi.mock('@/app/settings/profile/hooks/useTwoFactor', () => ({ useTwoFactor: () => ({}) }));
vi.mock('@/app/settings/profile/hooks/usePasskeys', () => ({
  usePasskeys: () => ({ loading: false, passkeys: [] }),
}));
vi.mock('@/app/settings/profile/hooks/useSessions', () => ({ useSessions: () => ({}) }));
for (const name of [
  'LogoutAllDialog',
  'PasskeysSection',
  'PasswordSection',
  'SessionsSection',
  'SetPasswordSection',
  'SingleSignOnSection',
  'TwoFactorSection',
]) {
  vi.doMock(`@/app/settings/profile/components/${name}`, () => ({ [name]: () => null }));
}
vi.mock('@/app/settings/profile/components/SettingsAccordion', () => ({
  SettingsAccordion: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

const USER = currentUser({ email: 'member-1@example.com' }) as User;
const NEXT = 'member-1-new@example.com';

async function changeEmailAnswered(mail: 'sent' | 'no-mail-server' | 'failed') {
  apiPatch.mockResolvedValue(apiResponse({ email: NEXT, mail, message: 'Server sentence' }));
  const { SecurityTab } = await import('./SecurityTab');
  render(
    <SecurityTab section="email" user={USER} setUser={() => {}} logout={async () => undefined} />,
  );
  fireEvent.change(document.querySelector('#email-next') as HTMLInputElement, {
    target: { value: NEXT },
  });
  fireEvent.change(document.querySelector('#email-password') as HTMLInputElement, {
    target: { value: 'Secret-Pass-1' },
  });
  fireEvent.submit(document.querySelector('#email-next')?.closest('form') as HTMLFormElement);
}

// #1782: each answer about the confirmation mail reads its own sentence.
describe('SecurityTab e-mail change', () => {
  beforeEach(() => apiPatch.mockReset());

  it.each([
    ['sent', 'emailCard.linkSent'],
    ['no-mail-server', 'emailCard.noMailServer'],
    ['failed', 'emailCard.mailFailed'],
  ] as const)('answered %s, it shows %s', async (mail, key) => {
    await changeEmailAnswered(mail);

    expect(await screen.findByText(key)).toBeTruthy();
  });
});
