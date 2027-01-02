import { act, renderHook } from '@testing-library/react';
import type { FormEvent } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { User } from '@/app/hooks/useAuth';
import { apiResponse } from '@/app/test/api-response';
import { currentUser } from '@/app/test/fixtures/contracts';
import { useEmailForm } from './useEmailForm';

const mocks = vi.hoisted(() => ({ patch: vi.fn() }));

vi.mock('@/app/lib/api', () => ({ default: { patch: mocks.patch } }));

const USER = currentUser({ email: 'member-1@example.com' });
const NEXT = 'member-1-new@example.com';
const MESSAGES = {
  passwordRequired: 'Password needed',
  errorFallback: 'Not changed',
  sent: 'Open the link sent to {email}.',
  noMailServer: 'No mail server: nothing sent to {email}; still {current}.',
  mailFailed: 'Mail to {email} failed; still {current}.',
};
const SUBMIT = { preventDefault: () => {} } as FormEvent;

/** Submits a change to `next`, with the server answering `mail`. */
async function submitWith(mail: 'sent' | 'no-mail-server' | 'failed', next = NEXT) {
  // The server's own sentence is English: the screen must not show it.
  mocks.patch.mockResolvedValue(apiResponse({ email: next, mail, message: 'Server sentence' }));
  const form = renderHook(() => useEmailForm(USER as User, MESSAGES)).result;
  act(() => {
    form.current.setEmail(next);
    form.current.setEmailPassword('Secret-Pass-1');
  });
  await act(async () => form.current.handleEmailSubmit(SUBMIT));
  return form.current;
}

// #1782: on a server that cannot send mail, the form says so instead of "we sent".
describe('useEmailForm', () => {
  afterEach(() => mocks.patch.mockReset());

  it('says where the link went when it was sent', async () => {
    const form = await submitWith('sent');

    expect(form.emailMessage).toBe(`Open the link sent to ${NEXT}.`);
    expect(form.emailError).toBeNull();
  });

  it('says no link went out when the server has no mail set up', async () => {
    const form = await submitWith('no-mail-server');

    expect(form.emailMessage).toBeNull();
    expect(form.emailError).toBe(`No mail server: nothing sent to ${NEXT}; still ${USER.email}.`);
  });

  it('says the mail failed when the mail server refused it', async () => {
    const form = await submitWith('failed');

    expect(form.emailMessage).toBeNull();
    expect(form.emailError).toBe(`Mail to ${NEXT} failed; still ${USER.email}.`);
  });

  // Addresses are filled in as typed, never read as replacement patterns or placeholders.
  it.each(["a$'b@example.com", '{current}@example.com'])('shows %s as typed', async next => {
    const form = await submitWith('no-mail-server', next);

    expect(form.emailError).toBe(`No mail server: nothing sent to ${next}; still ${USER.email}.`);
  });
});
