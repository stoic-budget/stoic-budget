import type { AxiosError } from 'axios';
import type React from 'react';
import type { ChangelogEntry } from '@/app/components/ChangelogModal';
import type { LucideProps } from '@/app/components/icons';
import { Bot, Monitor, Smartphone, Tablet } from '@/app/components/icons';

export type ApiErrorResponse = { message?: string; error?: { message?: string } };

export type UserSession = {
  id: string;
  device: string;
  browser: string;
  os: string;
  ipAddress: string | null;
  createdAt: string;
  lastUsedAt: string;
  isCurrent: boolean;
};

export type TimeZoneOption = {
  value: string;
  label: string;
};

export type NotificationPreferences = {
  statementUploaded: boolean;
  importCommitted: boolean;
  categoryChanges: boolean;
  memberActivity: boolean;
  dataDeleted: boolean;
  workspaceUpdated: boolean;
  parsingErrors: boolean;
  importFailures: boolean;
  uncategorizedItems: boolean;
  subscriptionPrompts: boolean;
  goalPace: boolean;
  monthlyRecap: boolean;
};

export const notificationChannels = ['inApp', 'email', 'telegram', 'push'] as const;
export type NotificationChannel = (typeof notificationChannels)[number];

export type NotificationChannelSet = Record<NotificationChannel, boolean>;

/** Per-event delivery matrix, keyed the same way as NotificationPreferences. */
export type NotificationChannelMatrix = Record<
  keyof NotificationPreferences,
  NotificationChannelSet
>;

export const notificationDigestModes = ['instant', 'daily', 'weekly'] as const;
export type NotificationDigestMode = (typeof notificationDigestModes)[number];

export type NotificationSettings = {
  channels: NotificationChannelMatrix;
  digestMode: NotificationDigestMode;
  quietHoursStart: number | null;
  quietHoursEnd: number | null;
};

export interface ChangelogPayload {
  entries?: ChangelogEntry[];
}

export const defaultNotificationPreferences: NotificationPreferences = {
  statementUploaded: true,
  importCommitted: true,
  categoryChanges: true,
  memberActivity: true,
  dataDeleted: true,
  workspaceUpdated: true,
  parsingErrors: true,
  importFailures: true,
  uncategorizedItems: true,
  subscriptionPrompts: true,
  goalPace: true,
  monthlyRecap: false,
};

export const defaultNotificationChannels: NotificationChannelMatrix = Object.fromEntries(
  (Object.keys(defaultNotificationPreferences) as Array<keyof NotificationPreferences>).map(key => [
    key,
    // The recap is opt-in: it starts switched off in every channel.
    { inApp: key !== 'monthlyRecap', email: false, telegram: false, push: false },
  ]),
) as NotificationChannelMatrix;

export const defaultNotificationSettings: NotificationSettings = {
  channels: defaultNotificationChannels,
  digestMode: 'instant',
  quietHoursStart: null,
  quietHoursEnd: null,
};

export const workspaceNotificationSettings: Array<{ key: keyof NotificationPreferences }> = [
  { key: 'statementUploaded' },
  { key: 'importCommitted' },
  { key: 'categoryChanges' },
  { key: 'memberActivity' },
  { key: 'dataDeleted' },
  { key: 'workspaceUpdated' },
];

export const systemNotificationSettings: Array<{ key: keyof NotificationPreferences }> = [
  { key: 'parsingErrors' },
  { key: 'importFailures' },
  { key: 'uncategorizedItems' },
  { key: 'subscriptionPrompts' },
  { key: 'goalPace' },
  { key: 'monthlyRecap' },
];

export const getApiErrorMessage = (error: unknown, fallback: string) => {
  const axiosError = error as AxiosError<ApiErrorResponse>;
  return (
    axiosError?.response?.data?.message || axiosError?.response?.data?.error?.message || fallback
  );
};

export const getSessionIcon = (device: string): React.ComponentType<LucideProps> => {
  const normalized = device.toLowerCase();
  if (normalized.includes('mobile')) return Smartphone;
  if (normalized.includes('tablet')) return Tablet;
  if (normalized.includes('bot')) return Bot;
  return Monitor;
};

const COMMON_TIMEZONES = [
  'UTC',
  'Europe/Moscow',
  'Asia/Almaty',
  'Asia/Astana',
  'Asia/Tashkent',
  'Europe/Berlin',
  'America/New_York',
];

type IntlWithSupportedValuesOf = typeof Intl & {
  supportedValuesOf?: (key: string) => string[];
};

export const resolveTimeZoneOptions = (): string[] => {
  const intl = Intl as IntlWithSupportedValuesOf;
  if (typeof Intl !== 'undefined' && typeof intl.supportedValuesOf === 'function') {
    try {
      const zones = intl.supportedValuesOf('timeZone');
      // Node and some browsers do not list "UTC": it is always offered, first.
      if (Array.isArray(zones) && zones.length > 0) {
        return zones.includes('UTC') ? zones : ['UTC', ...zones];
      }
    } catch {
      // Fallback below
    }
  }
  return COMMON_TIMEZONES;
};
