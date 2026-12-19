// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useJoinByInvitation } from './useJoinByInvitation';

const TOKEN = '0b9d6f2e-3c1a-4e7b-9a52-6d8f1c4e7a30';
const calls = vi.hoisted(() => [] as string[]);
const api = vi.hoisted(() => ({ failOn: '' }));

vi.mock('@/app/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u-1' } }) }));
vi.mock('@/app/lib/open-workspace', () => ({
  writeOpenWorkspaceId: (id: string) => calls.push(`open ${id}`),
}));
vi.mock('@/app/lib/workspace-locale-api', () => ({
  saveWorkspaceLocale: async (id: string) => void calls.push(`locale ${id}`),
}));
vi.mock('@/app/lib/query-fn-schema', () => ({
  checkContract: async (_name: string, data: unknown) => data,
}));
vi.mock('@/app/lib/api', () => {
  const record = (method: string) => async (url: string) => {
    calls.push(`${method} ${url}`);
    if (url === api.failOn) throw new Error('boom');
    return { data: { workspaceId: 'ws-9', user: { id: 'u-1' } } };
  };
  return { default: { post: record('post'), patch: record('patch') } };
});

const messages = { invalid: 'Not a link', failed: 'Failed' };
const answers = { locale: 'en' as const, timeZone: null };

describe('useJoinByInvitation', () => {
  beforeEach(() => {
    calls.length = 0;
    api.failOn = '';
  });

  it('accepts, makes the workspace the one to open, then marks onboarding done', async () => {
    const { result } = renderHook(() => useJoinByInvitation(answers, messages));
    await act(() => result.current.join(`https://budget.example.com/invite/${TOKEN}`));

    expect(calls).toEqual([
      `post /workspaces/invitations/${TOKEN}/accept`,
      'post /workspaces/ws-9/switch',
      'locale ws-9',
      'patch /users/me/onboarding',
      'open ws-9',
    ]);
  });

  it('opens no workspace and leaves onboarding open when marking it done fails', async () => {
    api.failOn = '/users/me/onboarding';
    const { result } = renderHook(() => useJoinByInvitation(answers, messages));
    await act(() => result.current.join(TOKEN));

    expect(calls).not.toContain('open ws-9');
    expect(result.current.error).toBe('Failed');
    expect(result.current.joining).toBe(false);
  });

  it('asks nothing of the server for text that holds no token', async () => {
    const { result } = renderHook(() => useJoinByInvitation(answers, messages));
    await act(() => result.current.join('not a link'));

    expect(calls).toEqual([]);
    expect(result.current.error).toBe('Not a link');
  });
});
