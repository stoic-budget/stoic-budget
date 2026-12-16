// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from '@/app/hooks/useAuth';
import { currentUser } from '@/app/test/fixtures/contracts';

const apiPatch = vi.hoisted(() => vi.fn());
// Labels resolve to their key path, so a control is found by the text it reads.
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
vi.mock('@/app/i18n', () => ({
  useIntlayer: () => i18nContent,
  useLocale: () => ({ locale: 'en', availableLocales: ['en'], setLocale: vi.fn() }),
}));
vi.mock('@/app/contexts/WorkspaceContext', () => ({
  useWorkspace: () => ({ currentWorkspace: { id: 'workspace-1' }, loading: false }),
}));

import { GeneralTab } from './GeneralTab';

const STORED = currentUser({ name: 'Member One', themePreference: 'dark' });
const NEW_NAME = 'Member Renamed';

/** Holds the user the way the settings page does, so a save reaches every form. */
function Harness() {
  const [user, setUser] = useState(STORED as User);
  return (
    <GeneralTab section="profile" user={user} setUser={setUser} logout={async () => undefined} />
  );
}

const nameInput = () => document.querySelector('#profile-name') as HTMLInputElement;
const weekStart = () => document.querySelector('#profile-week-start') as HTMLElement;
const saveButton = () => screen.getByRole('button', { name: 'profileCard.submit' });
const cardName = () => screen.getByRole('heading', { level: 6, name: /^Member/ }).textContent;

const pick = (select: HTMLElement, option: string) => {
  fireEvent.mouseDown(select);
  fireEvent.click(within(screen.getByRole('listbox')).getByText(option));
};

describe('GeneralTab', () => {
  beforeEach(() => {
    localStorage.clear();
    apiPatch.mockReset();
    // The server stores what it is sent and answers with the whole user.
    let stored = STORED;
    apiPatch.mockImplementation(async (_url: string, body: Partial<typeof STORED>) => {
      stored = { ...stored, ...body };
      return { data: { user: stored, message: 'ok' } };
    });
  });

  it('keeps unsaved profile edits when the theme is saved', async () => {
    render(<Harness />);
    fireEvent.change(nameInput(), { target: { value: NEW_NAME } });
    pick(weekStart(), 'profileCard.weekdays.monday');

    pick(
      screen.getByRole('combobox', { name: 'appearanceCard.themeLabel' }),
      'appearanceCard.light',
    );
    await screen.findByText('appearanceCard.title');

    expect(apiPatch).toHaveBeenCalledWith('/users/me/preferences', { themePreference: 'light' });
    expect(nameInput().value).toBe(NEW_NAME);
    expect(weekStart().textContent).toBe('profileCard.weekdays.monday');
    expect((saveButton() as HTMLButtonElement).disabled).toBe(false);
  });

  it('shows the stored name in the card until the new one is saved', async () => {
    render(<Harness />);
    fireEvent.change(nameInput(), { target: { value: NEW_NAME } });

    expect(cardName()).toBe(STORED.name);

    fireEvent.click(saveButton());

    await waitFor(() => expect(cardName()).toBe(NEW_NAME));
  });
});
