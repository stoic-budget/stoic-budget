import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { NotificationSettings } from '@/app/settings/profile/profileHelpers';
import { NotificationDeliveryCard } from './NotificationDeliveryCard';

const tx = (path: string[]) =>
  path.at(-1) === 'digestHelp' ? 'Summaries are sent in the morning, from 9:00 {zone} time.' : path.join('.');

const settings = {
  channels: {},
  digestMode: 'daily',
  quietHoursStart: null,
  quietHoursEnd: null,
} as unknown as NotificationSettings;

describe('NotificationDeliveryCard', () => {
  it('names the zone the summaries go out in', () => {
    render(
      <NotificationDeliveryCard
        tx={tx}
        settings={settings}
        saving={false}
        onChange={vi.fn()}
        timeZone="Europe/Berlin"
      />,
    );
    expect(
      screen.getByText('Summaries are sent in the morning, from 9:00 Europe/Berlin time.'),
    ).toBeTruthy();
  });

  it('says UTC when the profile zone is Auto, as the server sends them then', () => {
    render(
      <NotificationDeliveryCard tx={tx} settings={settings} saving={false} onChange={vi.fn()} />,
    );
    expect(screen.getByText('Summaries are sent in the morning, from 9:00 UTC time.')).toBeTruthy();
  });
});
