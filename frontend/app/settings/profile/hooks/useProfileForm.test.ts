import { act, renderHook } from '@testing-library/react';
import { type FormEvent, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { User } from '@/app/hooks/useAuth';
import { currentUser } from '@/app/test/fixtures/contracts';
import { useProfileForm } from './useProfileForm';

const mocks = vi.hoisted(() => ({ patch: vi.fn() }));

vi.mock('@/app/lib/api', () => ({ default: { patch: mocks.patch } }));

const USER = currentUser({ name: 'Member One', timeZone: 'Europe/Berlin', firstDayOfWeek: 1 });
const MESSAGES = { successFallback: 'Saved', errorFallback: 'Not saved', nameRequired: 'Enter your name' };
const SUBMIT = { preventDefault: () => {} } as FormEvent;

function renderProfileForm(initialUser: User | null = USER as User) {
  return renderHook(() => {
    const [user, setUser] = useState(initialUser);
    return { ...useProfileForm(user, setUser, MESSAGES), setUser };
  }).result;
}

describe('useProfileForm', () => {
  afterEach(() => {
    mocks.patch.mockReset();
    localStorage.clear();
  });

  it('fills in when the user loads', () => {
    const form = renderProfileForm(null);

    act(() => form.current.setUser(USER as User));

    expect(form.current.profileName).toBe(USER.name);
    expect(form.current.profileTimeZone).toBe(USER.timeZone);
    expect(form.current.profileFirstDayOfWeek).toBe(USER.firstDayOfWeek);
    expect(form.current.hasProfileChanges).toBe(false);
  });

  it('keeps every unsaved edit when another setting is saved', () => {
    const form = renderProfileForm();
    act(() => {
      form.current.setProfileName('Member Renamed');
      // "Auto" and "Follow the language" are choices too, not missing values.
      form.current.setProfileTimeZone('');
      form.current.setProfileDateFormat('ymd');
      form.current.setProfileFirstDayOfWeek(null);
    });

    act(() => form.current.setUser({ ...USER, themePreference: 'dark' } as User));

    expect(form.current.profileName).toBe('Member Renamed');
    expect(form.current.profileTimeZone).toBe('');
    expect(form.current.profileDateFormat).toBe('ymd');
    expect(form.current.profileFirstDayOfWeek).toBeNull();
    expect(form.current.hasProfileChanges).toBe(true);
  });

  it('follows the stored value only in the fields that were not edited', () => {
    const form = renderProfileForm();
    act(() => form.current.setProfileName('Member Renamed'));

    act(() =>
      form.current.setUser({ ...USER, name: 'Member Two', timeZone: 'Asia/Tokyo' } as User),
    );

    expect(form.current.profileName).toBe('Member Renamed');
    expect(form.current.profileTimeZone).toBe('Asia/Tokyo');
  });

  it('refuses a name of spaces only and sends nothing (#1786)', async () => {
    const form = renderProfileForm();
    act(() => form.current.setProfileName('   '));

    await act(() => form.current.handleProfileSubmit(SUBMIT));

    expect(mocks.patch).not.toHaveBeenCalled();
    expect(form.current.profileError).toBe(MESSAGES.nameRequired);
  });

  it('shows the stored values once saved', async () => {
    mocks.patch.mockResolvedValue({
      data: { user: { ...USER, name: 'Member Renamed' }, message: 'ok' },
    });
    const form = renderProfileForm();
    act(() => form.current.setProfileName('  Member Renamed '));

    await act(() => form.current.handleProfileSubmit(SUBMIT));

    expect(form.current.profileMessage).toBe(MESSAGES.successFallback);
    expect(form.current.profileName).toBe('Member Renamed');
    expect(form.current.hasProfileChanges).toBe(false);
  });

  it('keeps the edits when the save fails', async () => {
    mocks.patch.mockRejectedValue(new Error('offline'));
    const form = renderProfileForm();
    act(() => form.current.setProfileName('Member Renamed'));

    await act(() => form.current.handleProfileSubmit(SUBMIT));

    expect(form.current.profileError).toBeTruthy();
    expect(form.current.profileName).toBe('Member Renamed');
    expect(form.current.hasProfileChanges).toBe(true);
  });

  it('keeps what is typed while a save is on its way', async () => {
    let answer: (value: unknown) => void = () => {};
    mocks.patch.mockReturnValue(new Promise(resolve => (answer = resolve)));
    const form = renderProfileForm();
    act(() => form.current.setProfileName('Member Renamed'));

    let submitted: Promise<void> = Promise.resolve();
    act(() => {
      submitted = form.current.handleProfileSubmit(SUBMIT);
    });
    act(() => form.current.setProfileName('Member Renamed Again'));
    await act(async () => {
      answer({ data: { user: { ...USER, name: 'Member Renamed' }, message: 'ok' } });
      await submitted;
    });

    expect(form.current.profileName).toBe('Member Renamed Again');
    expect(form.current.hasProfileChanges).toBe(true);
  });
});
