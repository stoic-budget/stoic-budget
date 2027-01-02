'use client';
import { Alert, Box, Button, Card, CardContent, Container, Stack, Typography } from '@mui/material';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { ShieldCheck } from '@/app/components/icons';
import { SnapshotSkeleton } from '@/app/components/ui/snapshot-skeleton/SnapshotSkeleton';
import { Spinner } from '@/app/components/ui/spinner';
import { useAuth } from '@/app/hooks/useAuth';
import { useIntlayer } from '@/app/i18n';
import apiClient from '@/app/lib/api';
import { getApiErrorMessage } from '@/app/lib/api-error';
import { hasSessionCookie } from '@/app/lib/csrf';
import { checkContract, reportContractDrift } from '@/app/lib/query-fn-schema';
import { safeInternalPath } from '@/app/lib/safe-path';
import { forgetStoredUser } from '@/app/lib/theme-preference';
import { formatStoredDateTime } from '@/app/lib/user-format-store';

type InvitationStatus = 'pending' | 'accepted' | 'cancelled' | 'expired';

type InvitationInfo = {
  status: InvitationStatus;
  email: string;
  workspace: { id: string; name: string };
  role: string;
  expiresAt: string | null;
};

type CurrentUser = {
  id: string;
  email: string;
  name: string;
  workspaceId?: string | null;
};

export default function AcceptInvitePage() {
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const { forgetSession } = useAuth();
  const t = useIntlayer('invitePage');
  const tokenParam = params?.token;
  const token = Array.isArray(tokenParam) ? tokenParam[0] : tokenParam;

  const nextPath = useMemo(() => (token ? `/invite/${token}` : null), [token]);

  const [invitation, setInvitation] = useState<InvitationInfo | null>(null);
  const [invitationLoading, setInvitationLoading] = useState(false);
  const [invitationError, setInvitationError] = useState<string | null>(null);

  const [user, setUser] = useState<CurrentUser | null>(null);
  // Loading until the session is known: a signed-in visitor never sees "log in or sign up".
  const [authLoading, setAuthLoading] = useState(true);

  const [accepting, setAccepting] = useState(false);
  const [acceptError, setAcceptError] = useState<string | null>(null);
  const [acceptSuccess, setAcceptSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;

    setInvitationLoading(true);
    setInvitationError(null);

    apiClient
      .get(`/workspaces/invitations/${token}`)
      .then(response =>
        checkContract('InvitationPreview', response.data, '/workspaces/invitations/:token'),
      )
      .then(preview => {
        setInvitation(preview);
      })
      .catch((err: unknown) => {
        setInvitationError(getApiErrorMessage(err, t.errors.loadFailed.value));
      })
      .finally(() => {
        setInvitationLoading(false);
      });
  }, [token, t.errors.loadFailed.value]);

  useEffect(() => {
    if (!hasSessionCookie()) {
      setAuthLoading(false);
      return;
    }

    apiClient
      .get('/auth/me')
      .then(response => reportContractDrift('CurrentUser', response.data, '/auth/me'))
      .then(currentUser => {
        setUser(currentUser);
      })
      .catch(() => {
        forgetStoredUser();
        setUser(null);
      })
      .finally(() => {
        setAuthLoading(false);
      });
  }, []);

  const userEmail = user?.email;
  const invitationEmail = invitation?.email;
  const isEmailMatch = useMemo(() => {
    if (!(userEmail && invitationEmail)) return false;
    return userEmail.trim().toLowerCase() === invitationEmail.trim().toLowerCase();
  }, [invitationEmail, userEmail]);

  const loginHref = useMemo(() => {
    const safeNext = safeInternalPath(nextPath);
    return safeNext ? `/login?next=${encodeURIComponent(safeNext)}` : '/login';
  }, [nextPath]);

  const registerHref = useMemo(() => {
    const safeNext = safeInternalPath(nextPath);
    if (!(safeNext && token)) return '/register';
    return `/register?next=${encodeURIComponent(safeNext)}&invite=${encodeURIComponent(token)}`;
  }, [nextPath, token]);

  const handleAccept = async () => {
    if (!token) return;

    setAccepting(true);
    setAcceptError(null);
    setAcceptSuccess(null);

    await (async () => {
      const response = await apiClient.post(`/workspaces/invitations/${token}/accept`);

      const { workspaceId } = await checkContract(
        'InvitationAccepted',
        response.data,
        '/workspaces/invitations/:token/accept',
      );

      // The server's sentence is English only.
      setAcceptSuccess(t.messages.acceptedFallback.value);

      await (async () => {
        const storedUser = localStorage.getItem('user');
        if (storedUser) {
          const parsed = JSON.parse(storedUser) as Record<string, unknown>;
          localStorage.setItem('user', JSON.stringify({ ...parsed, workspaceId }));
        } else if (user) {
          localStorage.setItem('user', JSON.stringify({ ...user, workspaceId }));
        }
      })().catch(async () => {
        // ignore localStorage update issues
      });

      window.location.href = '/workspaces/overview';
    })()
      .catch(async err => {
        setAcceptError(getApiErrorMessage(err, t.errors.acceptFailed.value));
      })
      .finally(async () => {
        setAccepting(false);
      });
  };

  const handleLoginAsAnother = async () => {
    // Session cookies are httpOnly — only the server can drop them, so a local
    // cleanup is no longer enough to switch accounts.
    await apiClient.post('/auth/logout').catch(() => undefined);
    // The app-wide user too: /login sends a signed-in person on (#1786).
    forgetSession();
    router.push(loginHref);
  };

  if (!token) {
    return (
      <Container maxWidth="sm" sx={{ py: 8 }}>
        <Alert severity="error">{t.invalidLink}</Alert>
      </Container>
    );
  }

  return (
    <Container maxWidth="sm" sx={{ py: 8 }}>
      <Card variant="outlined">
        <CardContent>
          <Stack spacing={2}>
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1,
              }}
            >
              <ShieldCheck size={24} />
              <Typography
                variant="h5"
                sx={{
                  fontWeight: 500,
                }}
              >
                {t.title}
              </Typography>
            </Box>
            {/* "Log in or sign up" is for someone signed out; signed in, the buttons below say what to do (#1396). */}
            {!(user || authLoading) && (
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                }}
              >
                {t.subtitle}
              </Typography>
            )}

            {invitationError && <Alert severity="error">{invitationError}</Alert>}

            {invitationLoading && <SnapshotSkeleton id="invite" loading fallback="lines" />}

            {invitation && (
              <SnapshotSkeleton id="invite" loading={false}>
                <Stack spacing={1}>
                  <Typography variant="body2">
                    {t.details.workspace.value}: <b>{invitation.workspace?.name}</b>
                  </Typography>
                  <Typography variant="body2">
                    {t.details.role.value}: <b>{invitation.role}</b>
                  </Typography>
                  {invitation.expiresAt && (
                    <Typography variant="body2">
                      {t.details.expiresAt.value}:{' '}
                      <b>{formatStoredDateTime(invitation.expiresAt)}</b>
                    </Typography>
                  )}
                  <Typography variant="body2">
                    {t.details.email.value}: <b>{invitation.email}</b>
                  </Typography>

                  {invitation.status !== 'pending' && (
                    <Alert severity="info">{t.statusMessages[invitation.status].value}</Alert>
                  )}
                </Stack>
              </SnapshotSkeleton>
            )}

            {acceptError && <Alert severity="error">{acceptError}</Alert>}
            {acceptSuccess && <Alert severity="success">{acceptSuccess}</Alert>}

            <Stack
              direction="row"
              spacing={1}
              sx={{
                justifyContent: 'flex-end',
              }}
            >
              {authLoading ? (
                <Spinner size={20} />
              ) : !user ? (
                <>
                  <Button variant="outlined" onClick={() => router.push(loginHref)}>
                    {t.actions.login}
                  </Button>
                  <Button variant="contained" onClick={() => router.push(registerHref)}>
                    {t.actions.register}
                  </Button>
                </>
              ) : !invitation ? null : !isEmailMatch ? (
                <>
                  <Alert severity="warning" sx={{ flex: 1 }}>
                    {t.messages.wrongAccount.value} <b>{invitation.email}</b>
                  </Alert>
                  <Button variant="contained" onClick={() => void handleLoginAsAnother()}>
                    {t.actions.loginAnother}
                  </Button>
                </>
              ) : invitation.status === 'pending' ? (
                <Button
                  variant="contained"
                  onClick={handleAccept}
                  disabled={accepting}
                  startIcon={accepting ? <Spinner size={16} /> : null}
                >
                  {t.actions.accept}
                </Button>
              ) : (
                <Button
                  variant="contained"
                  onClick={() => {
                    window.location.href = '/workspaces/overview';
                  }}
                >
                  {t.actions.goToApp}
                </Button>
              )}
            </Stack>
          </Stack>
        </CardContent>
      </Card>
    </Container>
  );
}
