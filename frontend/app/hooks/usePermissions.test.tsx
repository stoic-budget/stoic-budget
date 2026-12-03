import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { User } from './useAuth';

const auth = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('./useAuth', () => ({ useAuth: () => ({ user: auth.user }) }));

import { usePermissions } from './usePermissions';

const asUser = (role: string): User => ({ role, permissions: [] }) as unknown as User;

describe('usePermissions', () => {
  // The sidebar shows Expenses and Income (payable.view) to everyone who may read the workspace.
  it.each(['user', 'viewer', 'admin'])('a %s sees the bills pages', role => {
    auth.user = asUser(role);
    const { result } = renderHook(() => usePermissions());
    expect(result.current.hasPermission('payable.view')).toBe(true);
  });

  it('a signed-out visitor sees nothing', () => {
    auth.user = null;
    const { result } = renderHook(() => usePermissions());
    expect(result.current.hasPermission('payable.view')).toBe(false);
  });
});
