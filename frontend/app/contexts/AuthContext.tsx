'use client';

import { usePathname, useRouter } from 'next/navigation';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import apiClient from '@/app/lib/api';
import { clearCsrfCookie, hasSessionCookie } from '@/app/lib/csrf';
import { readLocaleFromCookie, syncLocaleFromUser } from '@/app/lib/locale';
import { clearOpenWorkspaceId } from '@/app/lib/open-workspace';
import { isPublicPath } from '@/app/lib/public-paths';
import { getQueryClient } from '@/app/lib/query-client';
import { reportContractDrift } from '@/app/lib/query-fn-schema';
import { isSessionRefused } from '@/app/lib/session-refused';
import {
  DEFAULT_THEME_PREFERENCE,
  forgetStoredUser,
  resolveThemePreference,
  THEME_STORAGE_EVENT,
  type ThemePreference,
} from '@/app/lib/theme-preference';
import type { DateFormatPreference } from '@/app/lib/user-format';
import { notifyUserFormatChanged } from '@/app/lib/user-format-store';

/**
 * The signed-in user as the app holds it. Fed by `GET /auth/me` (contract
 * `CurrentUser`) and by the user objects other endpoints return, some of which
 * leave fields out — hence the optional fields.
 */
export interface User {
  id: string;
  email: string;
  name: string;
  role: string;
  workspaceId?: string | null;
  permissions?: string[] | null;
  telegramId?: string | null;
  telegramChatId?: string | null;
  locale?: string;
  timeZone?: string | null;
  dateFormat?: DateFormatPreference;
  firstDayOfWeek?: number | null;
  uiDensity?: 'comfortable' | 'compact';
  reduceMotion?: boolean;
  /** Daily-quote banner above the pages; absent means on. */
  showDailyQuote?: boolean;
  /** Whole units on overviews; absent means on. */
  roundAmounts?: boolean;
  themePreference?: ThemePreference;
  /** Tile style picked on receipt maps; null follows the server default. */
  mapStylePreference?: string | null;
  lastLogin?: string | null;
  avatarUrl?: string | null;
  onboardingCompletedAt?: string | null;
  /** When the welcome tutorial was closed; null opens it after sign-up. */
  welcomeTutorialSeenAt?: string | null;
  /** Page hints closed so far: page id → highest version seen; absent means unknown. */
  pageHintsSeen?: Record<string, number>;
  /** False for an account made by single sign-on until its owner sets a password. */
  passwordSet?: boolean;
  /** What's new: the newest changelog entry seen and its date (or the sign-up time). */
  changelogSeenId?: string | null;
  changelogSeenAt?: string | null;
}

export interface AuthContextValue {
  user: User | null;
  loading: boolean;
  /** Signs out and opens the sign-in page; after a deleted account, the page says so. */
  logout: (reason?: 'account-deleted') => Promise<void>;
  /**
   * Forgets the session here once the server has ended it (logout everywhere,
   * this session, "log in with another account"): the next page sees no one
   * signed in instead of the user still held in memory.
   */
  forgetSession: () => void;
  setUser: React.Dispatch<React.SetStateAction<User | null>>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const normalizeUser = (user: User): User => ({
  ...user,
  themePreference: resolveThemePreference(user.themePreference ?? DEFAULT_THEME_PREFERENCE),
});

const clearStoredSession = (): void => {
  // Tokens now live in httpOnly cookies that only the server can clear. These
  // two removals stay to evict values left over from before that migration.
  localStorage.removeItem('access_token');
  localStorage.removeItem('refresh_token');
  forgetStoredUser();
  // The next person to sign in here must not ask for this one's workspace.
  clearOpenWorkspaceId();
  // The CSRF cookie is readable, so it is ours to clear — and it must be, or
  // the next mount still believes there is a session.
  clearCsrfCookie();
  // Кэш React Query переживает смену пользователя в той же вкладке, поэтому
  // чистится вместе с токенами — и на логауте, и на невалидном /auth/me.
  getQueryClient().clear();
};

/** Wait before asking for the profile again: 1 s, doubling, then every 15 s. */
const retryDelay = (failures: number): number => Math.min(1000 * 2 ** (failures - 1), 15_000);

const needsOnboarding = (user: User, pathname: string): boolean =>
  user.onboardingCompletedAt == null &&
  !pathname.startsWith('/onboarding') &&
  !pathname.startsWith('/login') &&
  !pathname.startsWith('/register') &&
  !pathname.startsWith('/invite/') &&
  !pathname.startsWith('/shared/');

/**
 * Single owner of the signed-in user. Every `useAuth()` call used to hold its
 * own copy of this state and issue its own `/auth/me` request; now the profile
 * is loaded once per access token and shared through context.
 */
export function AuthProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  // Whether the profile has been loaded for the current session. The access
  // token itself is httpOnly and unreadable now, so session presence is tracked
  // through the companion CSRF cookie, which the server sets and clears
  // alongside it. Re-checked on navigation so a logout in this tab is noticed
  // without a full reload.
  const loadedSessionRef = useRef(false);
  // Requests in a row that got no verdict on the session; `attempt` asks again.
  const failuresRef = useRef(0);
  // The pending "ask again"; a navigation asks at once, so it must not leave a second chain behind.
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Bumped when the profile arrives after failures: what loaded beside it (the
  // workspaces) failed too, so the app below mounts again.
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    if (!hasSessionCookie()) {
      if (loadedSessionRef.current) {
        loadedSessionRef.current = false;
        setUser(null);
      }
      setLoading(false);
      return;
    }
    // `attempt` is only here to run this again after a failed request.
    void attempt;
    if (loadedSessionRef.current) {
      return;
    }
    loadedSessionRef.current = true;

    apiClient
      .get('/auth/me')
      // Drift is reported, not thrown: the catch below would sign the user out.
      .then(response => reportContractDrift('CurrentUser', response.data, '/auth/me'))
      .then(user => {
        const nextUser = normalizeUser(user);
        if (failuresRef.current > 0 && !isPublicPath(window.location.pathname)) {
          setGeneration(value => value + 1);
        }
        failuresRef.current = 0;
        setUser(nextUser);
        setLoading(false);
        // The profile is in: a failure below (storage full or off) says nothing about
        // the session, so it must not reach the catch, which asks /auth/me again.
        try {
          localStorage.setItem('user', JSON.stringify(nextUser));
          notifyUserFormatChanged();
          if (readLocaleFromCookie() == null) {
            syncLocaleFromUser(nextUser);
          }
          window.dispatchEvent(new CustomEvent(THEME_STORAGE_EVENT));
          if (needsOnboarding(nextUser, window.location.pathname)) {
            router.push('/onboarding');
          }
        } catch (sideEffectError) {
          console.warn('Could not finish loading the profile', sideEffectError);
        }
      })
      .catch((error: unknown) => {
        loadedSessionRef.current = false;
        const isPublic = isPublicPath(window.location.pathname);
        if (!isSessionRefused(error)) {
          // The session may well be fine: keep it, keep the loader and ask again.
          // A page anyone may open does not wait.
          failuresRef.current += 1;
          if (isPublic) setLoading(false);
          retryTimerRef.current = setTimeout(
            () => setAttempt(value => value + 1),
            retryDelay(failuresRef.current),
          );
          return;
        }
        // Session invalid — drop the local copy and bounce to login, except
        // from a page anyone may open (the login page itself, a shared link).
        clearStoredSession();
        setLoading(false);
        if (!isPublic) {
          router.push('/login');
        }
      });
  }, [router, pathname, attempt]);

  const forgetSession = useCallback(() => {
    loadedSessionRef.current = false;
    clearStoredSession();
    setUser(null);
  }, []);

  const logout = useCallback(
    async (reason?: 'account-deleted') => {
      // A deleted account's sessions are already revoked: asking the server would
      // answer 401, and the refresh that follows would open /login without the note.
      if (reason !== 'account-deleted') {
        // No try/finally: React Compiler skips components containing one.
        await apiClient.post('/auth/logout').catch((error: unknown) => {
          console.error('Logout error:', error);
        });
      }
      forgetSession();
      if (reason === 'account-deleted') {
        // A full load, ahead of any request of the dead session sending it to bare /login.
        window.location.assign('/login?account=deleted');
        return;
      }
      router.push('/login');
    },
    [router, forgetSession],
  );

  const value = useMemo<AuthContextValue>(
    () => ({ user, loading, logout, forgetSession, setUser }),
    [user, loading, logout, forgetSession],
  );

  return (
    <AuthContext.Provider value={value}>
      <React.Fragment key={generation}>{children}</React.Fragment>
    </AuthContext.Provider>
  );
}

export function useAuthContext(): AuthContextValue {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
