'use client';

import { ThemeProvider } from '@mui/material/styles';
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { QueryClientProvider } from '@tanstack/react-query';
import { enUS } from 'date-fns/locale/en-US';
import { useTheme as useNextTheme } from 'next-themes';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Toaster } from 'react-hot-toast';
import { IntlayerProviderContent } from 'react-intlayer';
import { LocalePackGate, loadLocalePack } from '@/app/i18n';
import { useAppearancePreferences } from '@/app/lib/appearance-preferences';
import { migrateLegacyStorageKeys } from '@/app/lib/legacy-storage-keys';
import {
  type AppLocale,
  isSupportedLocale,
  persistLocaleToCookie,
  readLocaleFromCookie,
} from '@/app/lib/locale';
import { usePickerLocale, withWeekStart } from '@/app/lib/picker-locale';
import { getQueryClient } from '@/app/lib/query-client';
import {
  getStoredThemePreference,
  persistPaletteModeCookie,
  type ResolvedAppTheme,
  resolveThemePreference,
  THEME_STORAGE_EVENT,
} from '@/app/lib/theme-preference';
import { useUserFormat } from '@/app/lib/user-format-store';
import { DemoBanner } from './components/demo/DemoBanner';
import { KeyboardShortcutsProvider } from './components/keyboard-shortcuts-provider';
import { OfflineBanner } from './components/pwa/OfflineBanner';
import { ServiceWorkerRegistrar } from './components/pwa/ServiceWorkerRegistrar';
import { TopBanners } from './components/TopBanners';
import { PastMonthBanner } from './components/versions/PastMonthBanner';
import { ReadOnlyEchoFilter } from './components/versions/ReadOnlyEchoFilter';
import { VersionBanner } from './components/versions/VersionBanner';
import { AuthProvider } from './contexts/AuthContext';
import { CurrencyDisplayProvider } from './contexts/CurrencyDisplayContext';
import { NotificationProvider } from './contexts/NotificationContext';
import { useWorkspace, WorkspaceProvider } from './contexts/WorkspaceContext';
import { useAutoTheme } from './hooks/useAutoTheme';
import { useHTMLLanguage } from './hooks/useHTMLLanguage';
import { useThemeColorMeta } from './hooks/useThemeColorMeta';
import { useWorkspaceLocaleSync } from './hooks/useWorkspaceLocaleSync';
import { createAppTheme } from './theme';

// Before anything below reads its saved preferences.
if (typeof window !== 'undefined') {
  try {
    migrateLegacyStorageKeys(window.localStorage);
  } catch {
    // Storage blocked (private mode, disabled cookies): nothing to move.
  }
}

// The toasts sit at the top of the window, outside the body's safe-area padding:
// on a phone with a notch they started under the status bar.
const TOASTER_CONTAINER_STYLE = { top: 'calc(16px + env(safe-area-inset-top, 0px))' };

const TOASTER_OPTS = {
  duration: 3000,
  style: {
    fontSize: '14px',
    background: 'var(--card-bg)',
    color: 'var(--foreground)',
    border: '1px solid var(--border-color)',
  },
};

function HtmlLanguageSync(): null {
  useHTMLLanguage();
  return null;
}

function ThemePreferenceSync(): null {
  const [themePreference, setThemePreference] = useState(getStoredThemePreference);

  useEffect(() => {
    const syncThemePreference = (): void => {
      setThemePreference(resolveThemePreference(getStoredThemePreference()));
    };
    const handleThemePreferenceEvent = (): void => {
      syncThemePreference();
    };
    window.addEventListener('storage', syncThemePreference);
    window.addEventListener(THEME_STORAGE_EVENT, handleThemePreferenceEvent);
    return (): void => {
      window.removeEventListener('storage', syncThemePreference);
      window.removeEventListener(THEME_STORAGE_EVENT, handleThemePreferenceEvent);
    };
  }, []);

  useAutoTheme(themePreference);
  return null;
}

function WorkspaceScopedProviders({
  children,
  mounted,
}: {
  children: React.ReactNode;
  mounted: boolean;
}): React.JSX.Element {
  const { currentWorkspace } = useWorkspace();
  useWorkspaceLocaleSync();
  const workspaceId = currentWorkspace?.id ?? null;
  // Page hooks mostly do not refetch on workspace change, so a real switch
  // between two loaded workspaces remounts the page tree. The initial
  // null -> id transition on every page load must NOT remount: it would throw
  // away all page state and redo every request just after the first render.
  const [initialWorkspaceId, setInitialWorkspaceId] = useState(workspaceId);
  if (initialWorkspaceId === null && workspaceId !== null) {
    setInitialWorkspaceId(workspaceId);
  }
  const scopeKey =
    workspaceId === null || workspaceId === initialWorkspaceId ? 'initial' : workspaceId;
  return (
    <CurrencyDisplayProvider>
      <NotificationProvider>
        <KeyboardShortcutsProvider>
          {mounted ? (
            <Toaster
              position="top-center"
              toastOptions={TOASTER_OPTS}
              containerStyle={TOASTER_CONTAINER_STYLE}
            />
          ) : null}
          {mounted ? (
            <>
              <ReadOnlyEchoFilter />
              <ServiceWorkerRegistrar />
              <TopBanners>
                <OfflineBanner />
                <DemoBanner />
                <VersionBanner />
                {/* Reads the address; under Suspense so it never holds the page's render. */}
                <React.Suspense fallback={null}>
                  <PastMonthBanner />
                </React.Suspense>
              </TopBanners>
            </>
          ) : null}
          <React.Fragment key={scopeKey}>{children}</React.Fragment>
        </KeyboardShortcutsProvider>
      </NotificationProvider>
    </CurrencyDisplayProvider>
  );
}

export function Providers({
  children,
  initialLocale,
  initialPaletteMode = 'light',
}: {
  children: React.ReactNode;
  initialLocale: AppLocale;
  initialPaletteMode?: ResolvedAppTheme;
}): React.JSX.Element {
  const { resolvedTheme } = useNextTheme();
  const [mounted, setMounted] = useState(false);
  const [locale, setLocale] = useState<AppLocale>(() => readLocaleFromCookie() ?? initialLocale);
  // Without it every date picker spoke English: month names, placeholders, labels.
  const pickerLocale = usePickerLocale(locale);
  // The profile's first day of the week, over the language's own (English's is the adapter default).
  const { firstDayOfWeek } = useUserFormat().preferences;
  const adapterLocale = useMemo(() => {
    const base = pickerLocale?.dateLocale ?? (firstDayOfWeek == null ? undefined : enUS);
    return base && withWeekStart(base, firstDayOfWeek);
  }, [pickerLocale, firstDayOfWeek]);
  // Before mount, the server's guess from the cookie, so hydration matches the SSR markup.
  const paletteMode: ResolvedAppTheme =
    mounted && resolvedTheme ? (resolvedTheme === 'dark' ? 'dark' : 'light') : initialPaletteMode;
  const { density, reduceMotion } = useAppearancePreferences();
  const muiTheme = useMemo(
    () => createAppTheme(paletteMode, { density, reduceMotion }),
    [paletteMode, density, reduceMotion],
  );
  useEffect(() => {
    setMounted(true);
  }, []);
  useEffect(() => {
    if (mounted && resolvedTheme) persistPaletteModeCookie(paletteMode);
  }, [mounted, resolvedTheme, paletteMode]);
  useThemeColorMeta(paletteMode, mounted && Boolean(resolvedTheme));
  useEffect(() => {
    const cookieLocale = readLocaleFromCookie() ?? initialLocale;
    void loadLocalePack(cookieLocale).then(() => setLocale(cookieLocale));
  }, [initialLocale]);
  useEffect(() => {
    persistLocaleToCookie(locale);
  }, [locale]);
  const handleLocaleChange = useCallback((nextLocale: string): void => {
    if (!isSupportedLocale(nextLocale)) return;
    persistLocaleToCookie(nextLocale);
    // Switch once the language's pack is in, so the UI never renders without texts.
    void loadLocalePack(nextLocale).then(() => setLocale(nextLocale));
  }, []);
  return (
    <IntlayerProviderContent locale={locale} setLocale={handleLocaleChange}>
      <LocalePackGate locale={locale}>
        <HtmlLanguageSync />
        <ThemePreferenceSync />
        <ThemeProvider theme={muiTheme}>
          <LocalizationProvider
            dateAdapter={AdapterDateFns}
            adapterLocale={adapterLocale}
            localeText={pickerLocale?.localeText}
          >
            {/* Выше AuthProvider и WorkspaceProvider: их собственные запросы —
                следующие цели миграции, а NotificationProvider внутри
                WorkspaceScopedProviders уже использует кэш. Строго вне
                WorkspaceScopedProviders: внутри время жизни кэша привязалось бы к
                идентичности воркспейса вместо сегмента workspaceId в ключе. */}
            <QueryClientProvider client={getQueryClient()}>
              <AuthProvider>
                <WorkspaceProvider>
                  <WorkspaceScopedProviders mounted={mounted}>{children}</WorkspaceScopedProviders>
                </WorkspaceProvider>
              </AuthProvider>
            </QueryClientProvider>
          </LocalizationProvider>
        </ThemeProvider>
      </LocalePackGate>
    </IntlayerProviderContent>
  );
}
