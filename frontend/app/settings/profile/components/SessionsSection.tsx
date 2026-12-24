'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { LogOut } from '@/app/components/icons';
import { Alert } from '@/app/components/ui/alert';
import { EmptyStateIllustration } from '@/app/components/ui/EmptyStateIllustration';
import { SnapshotSkeleton } from '@/app/components/ui/snapshot-skeleton/SnapshotSkeleton';
import { Spinner } from '@/app/components/ui/spinner';
import { formatDateTime, type UserFormatPreferences } from '@/app/lib/user-format';
import { getSessionIcon, type UserSession } from '@/app/settings/profile/profileHelpers';
import { tokens } from '@/lib/theme-tokens';

/** Sessions listed before "Show all": a long-lived account gathers hundreds, each a card. */
const SESSIONS_SHOWN = 5;

/** The most recent sessions, the current one always among them. */
export function sessionsShown(sessions: UserSession[], showAll: boolean): UserSession[] {
  if (showAll || sessions.length <= SESSIONS_SHOWN) return sessions;
  const recent = sessions.slice(0, SESSIONS_SHOWN);
  const current = sessions.find(session => session.isCurrent);
  return current && !recent.includes(current) ? [current, ...recent.slice(0, -1)] : recent;
}

type Props = {
  t: {
    sessionsCard: {
      lastLoginLabel: { value: string };
      logoutAllButton: { value: string };
    };
  };
  tx: (path: string[]) => string;
  sessionsMessage: string | null;
  sessionsError: string | null;
  sessionsLoading: boolean;
  sessions: UserSession[];
  userLastLogin: string | null | undefined;
  logoutSessionLoadingId: string | null;
  handleLogoutSession: (session: UserSession) => Promise<void>;
  handleLogoutAll: () => Promise<void>;
  formatPreferences: UserFormatPreferences;
  /** The profile's zone; empty is "Auto", the device's. Times are read on it and name it. */
  timeZone: string | null | undefined;
};

export function SessionsSection({
  t,
  tx,
  sessionsMessage,
  sessionsError,
  sessionsLoading,
  sessions,
  userLastLogin,
  logoutSessionLoadingId,
  handleLogoutSession,
  handleLogoutAll,
  formatPreferences,
  timeZone,
}: Props) {
  const zone = { timeZone };
  const [showAll, setShowAll] = useState(false);
  const shown = sessionsShown(sessions, showAll);
  return (
    <Stack spacing={2.5}>
      <EmptyStateIllustration name="sessions" size="sm" />
      {sessionsMessage && <Alert variant="success">{sessionsMessage}</Alert>}
      {sessionsError && <Alert variant="error">{sessionsError}</Alert>}
      <Alert variant="warning">{tx(['sessionsCard', 'securityHint'])}</Alert>

      <Box
        sx={{
          borderRadius: tokens.radius.lg,
          border: '1px solid',
          borderColor: 'divider',
          bgcolor: 'action.hover',
          px: 2,
          py: 1.5,
          fontSize: 14,
          color: 'text.secondary',
        }}
      >
        <Typography component="span" sx={{ fontWeight: 500, color: 'text.primary', fontSize: 14 }}>
          {t.sessionsCard.lastLoginLabel.value}:
        </Typography>{' '}
        {userLastLogin ? formatDateTime(userLastLogin, formatPreferences, zone) : '—'}
      </Box>

      <Stack spacing={1.5}>
        <Typography variant="body2" sx={{ fontWeight: 500, color: 'text.primary' }}>
          {tx(['sessionsCard', 'activeSessionsLabel'])}
        </Typography>

        {sessionsLoading ? (
          <SnapshotSkeleton id="settings-sessions" loading fallback="list" />
        ) : sessions.length ? (
          <SnapshotSkeleton id="settings-sessions" loading={false}>
            <Stack spacing={1}>
              {shown.map(session => {
                const SessionIcon = getSessionIcon(session.device);
                const isLogoutLoading = logoutSessionLoadingId === session.id;

                return (
                  <Box
                    key={session.id}
                    sx={{
                      display: 'flex',
                      flexDirection: { xs: 'column', md: 'row' },
                      gap: 2,
                      borderRadius: tokens.radius.lg,
                      border: '1px solid',
                      borderColor: 'divider',
                      bgcolor: 'background.paper',
                      px: 2,
                      py: 2,
                      alignItems: { md: 'flex-start' },
                      justifyContent: { md: 'space-between' },
                    }}
                  >
                    <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5 }}>
                      <Box
                        sx={{
                          mt: 0.5,
                          display: 'flex',
                          height: 40,
                          width: 40,
                          alignItems: 'center',
                          justifyContent: 'center',
                          borderRadius: tokens.radius.sm,
                          bgcolor: 'transparent',
                          color: 'primary.main',
                          flexShrink: 0,
                        }}
                      >
                        <SessionIcon size={20} />
                      </Box>
                      <Stack spacing={0.5}>
                        <Box
                          sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}
                        >
                          <Typography
                            variant="body2"
                            sx={{ fontWeight: 500, color: 'text.primary' }}
                          >
                            {`${session.device} · ${session.browser}`}
                          </Typography>
                          {session.isCurrent && (
                            <Chip
                              label={tx(['sessionsCard', 'currentSessionBadge'])}
                              color="info"
                              size="small"
                              variant="outlined"
                            />
                          )}
                        </Box>
                        <Typography
                          variant="body2"
                          sx={{
                            color: 'text.secondary',
                          }}
                        >
                          {session.os}
                          {session.ipAddress
                            ? ` · ${tx(['sessionsCard', 'ipLabel'])}: ${session.ipAddress}`
                            : ''}
                        </Typography>
                        <Typography
                          variant="caption"
                          sx={{
                            color: 'text.secondary',
                          }}
                        >
                          {tx(['sessionsCard', 'lastActiveLabel'])}:{' '}
                          {formatDateTime(session.lastUsedAt, formatPreferences, zone)}
                        </Typography>
                      </Stack>
                    </Box>

                    <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
                      <Button
                        variant={session.isCurrent ? 'contained' : 'outlined'}
                        color={session.isCurrent ? 'error' : 'primary'}
                        onClick={() => handleLogoutSession(session)}
                        disabled={isLogoutLoading}
                        startIcon={isLogoutLoading ? <Spinner size={14} /> : <LogOut size={18} />}
                        size="small"
                      >
                        {tx(['sessionsCard', 'logoutSessionButton'])}
                      </Button>
                    </Box>
                  </Box>
                );
              })}
              {shown.length < sessions.length && (
                <Button
                  variant="text"
                  size="small"
                  onClick={() => setShowAll(true)}
                  sx={{ alignSelf: 'flex-start' }}
                >
                  {tx(['sessionsCard', 'showAll']).replace('{{count}}', String(sessions.length))}
                </Button>
              )}
            </Stack>
          </SnapshotSkeleton>
        ) : (
          <Box
            sx={{
              borderRadius: tokens.radius.lg,
              border: '1px dashed',
              borderColor: 'divider',
              bgcolor: 'action.hover',
              px: 2,
              py: 3,
              fontSize: 14,
              color: 'text.secondary',
            }}
          >
            {tx(['sessionsCard', 'emptySessionsLabel'])}
          </Box>
        )}
      </Stack>

      <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
        <Button
          variant="contained"
          color="error"
          onClick={handleLogoutAll}
          startIcon={<LogOut size={18} />}
        >
          {t.sessionsCard.logoutAllButton.value}
        </Button>
      </Box>
    </Stack>
  );
}
