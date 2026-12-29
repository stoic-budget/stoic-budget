// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { UserSession } from '@/app/settings/profile/profileHelpers';

vi.mock('@/app/components/ui/EmptyStateIllustration', () => ({ EmptyStateIllustration: () => null }));
vi.mock('@/app/components/ui/snapshot-skeleton/SnapshotSkeleton', () => ({
  SnapshotSkeleton: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
}));

import { SessionsSection, sessionsShown } from './SessionsSection';

const session = (n: number, isCurrent = false): UserSession => ({
  id: `session-${n}`,
  device: `Device ${n}`,
  browser: 'Browser',
  os: 'OS',
  ipAddress: null,
  createdAt: '2026-11-01T10:00:00.000Z',
  lastUsedAt: '2026-11-01T10:00:00.000Z',
  isCurrent,
});
const many = (count: number, currentAt = -1) =>
  Array.from({ length: count }, (_, n) => session(n, n === currentAt));

describe('sessionsShown', () => {
  it('keeps a short list whole', () => {
    expect(sessionsShown(many(3), false)).toHaveLength(3);
  });

  it('shows the five most recent, the current one always among them', () => {
    const sessions = many(40, 30);
    const shown = sessionsShown(sessions, false);

    expect(shown).toHaveLength(5);
    expect(shown[0].isCurrent).toBe(true);
    expect(shown.slice(1).map(s => s.id)).toEqual(sessions.slice(0, 4).map(s => s.id));
  });

  it('shows them all once asked', () => {
    expect(sessionsShown(many(40), true)).toHaveLength(40);
  });
});

describe('SessionsSection', () => {
  it('draws five cards and a "Show all" that brings the rest', () => {
    const sessions = many(12, 0);
    render(
      <SessionsSection
        t={{ sessionsCard: { lastLoginLabel: { value: 'Last login' }, logoutAllButton: { value: 'Log out all' } } }}
        tx={path => (path.at(-1) === 'showAll' ? 'Show all ({{count}})' : path.join('.'))}
        sessionsMessage={null}
        sessionsError={null}
        sessionsLoading={false}
        sessions={sessions}
        userLastLogin={null}
        logoutSessionLoadingId={null}
        handleLogoutSession={vi.fn()}
        handleLogoutAll={vi.fn()}
        formatPreferences={{ locale: 'en', dateFormat: null, firstDayOfWeek: null }}
        timeZone="UTC"
      />,
    );

    expect(screen.getAllByText(/^Device \d+ · Browser$/)).toHaveLength(5);
    fireEvent.click(screen.getByText(`Show all (${sessions.length})`));
    expect(screen.getAllByText(/^Device \d+ · Browser$/)).toHaveLength(sessions.length);
    expect(screen.queryByText(/^Show all/)).toBeNull();
  });

  it('reads last login and last activity on the chosen zone, in the chosen format, and names the zone', () => {
    // 22:30 UTC on 1 November is 03:30 on 2 November in Almaty (UTC+5).
    const moment = '2026-11-01T22:30:00.000Z';
    const { container } = render(
      <SessionsSection
        t={{ sessionsCard: { lastLoginLabel: { value: 'Last login' }, logoutAllButton: { value: 'Log out all' } } }}
        tx={path => path.join('.')}
        sessionsMessage={null}
        sessionsError={null}
        sessionsLoading={false}
        sessions={[{ ...session(1, true), lastUsedAt: moment }]}
        userLastLogin={moment}
        logoutSessionLoadingId={null}
        handleLogoutSession={vi.fn()}
        handleLogoutAll={vi.fn()}
        formatPreferences={{ locale: 'en', dateFormat: 'dmy' }}
        timeZone="Asia/Almaty"
      />,
    );

    const text = container.textContent ?? '';
    expect(text).toMatch(/Last login: 02\.11\.2026, 3:30\sAM GMT\+5/);
    expect(text).toMatch(/sessionsCard\.lastActiveLabel: 02\.11\.2026, 3:30\sAM GMT\+5/);
  });
});
