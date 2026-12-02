'use client';

import Link from 'next/link';
import { useIntlayer } from '@/app/i18n';

/**
 * Subscriptions and Habits, two pages of one section: text tabs as links, the
 * open one in ink over a sage underline, like the app's other view switches.
 */
export function SubscriptionsSwitch({ current }: { current: 'subscriptions' | 'habits' }) {
  const t = useIntlayer('habitsPage');
  const tabs = [
    { key: 'subscriptions', href: '/subscriptions', label: t.tabs.subscriptions },
    { key: 'habits', href: '/subscriptions/habits', label: t.tabs.habits },
  ] as const;
  return (
    <nav aria-label={t.tabs.label.value} className="seneca-text-tabs seneca-subscriptions-switch">
      {tabs.map(tab => (
        <Link
          key={tab.key}
          href={tab.href}
          className="seneca-text-tabs__tab"
          aria-current={tab.key === current ? 'page' : undefined}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
