// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const textProxy = (path: string): unknown =>
  new Proxy(
    {},
    {
      get: (_target, prop) =>
        prop === 'value' ? path : textProxy(path ? `${path}.${String(prop)}` : String(prop)),
    },
  );

vi.mock('@/app/i18n', () => ({ useIntlayer: (key: string) => textProxy(key) }));
vi.mock('@/app/hooks/usePermissions', () => ({
  usePermissions: () => ({ hasPermission: () => true }),
}));
vi.mock('@/app/settings/profile/hooks/useSettingsText', () => ({
  useSettingsText: () => ({ tx: (path: string[]) => path.join('.') }),
}));
vi.mock('@/app/settings/profile/hooks/useNotifications', () => ({
  useNotifications: () => ({}),
}));
vi.mock('@/app/settings/profile/components/NotificationsSection', () => ({
  NotificationsSection: () => <div>channels</div>,
}));
vi.mock('@/app/settings/profile/components/PushNotificationsCard', () => ({
  PushNotificationsCard: () => <div>push</div>,
}));
vi.mock('@/app/settings/profile/components/CalendarFeedSection', () => ({
  CalendarFeedSection: () => <div>calendar</div>,
}));
vi.mock('@/app/settings/telegram/TelegramSettingsPanel', () => ({
  TelegramSettingsPanel: () => <div>telegram</div>,
}));

import type { SettingsSectionId } from '@/app/settings/profile/helpers/settings-url-state';
import { NotificationsTab } from './NotificationsTab';

const props = {
  user: {} as never,
  setUser: vi.fn(),
  logout: vi.fn(async () => undefined),
};

const SECTIONS = ['push', 'telegram', 'calendar'] as const;

const expanded = (): string[] =>
  SECTIONS.filter(id =>
    document.getElementById(`settings-section-${id}`)?.querySelector('[aria-expanded="true"]'),
  );

describe('NotificationsTab', () => {
  it('starts with every section collapsed', () => {
    render(<NotificationsTab section={null} {...props} />);

    expect(expanded()).toEqual([]);
  });

  it.each(SECTIONS)('opens only the deep-linked %s section', id => {
    render(<NotificationsTab section={id as SettingsSectionId} {...props} />);

    expect(expanded()).toEqual([id]);
  });
});
