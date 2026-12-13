'use client';

import { Alert, Container } from '@mui/material';
import { useAuth } from '@/app/hooks/useAuth';
import { useIntlayer } from '@/app/i18n';
import { AdminHeader } from '../components/AdminGroup';

/**
 * Users and sign-in settings belong to the server's administrator. Nobody else
 * mounts the page, so none of its requests are sent just to be refused.
 */
export default function UsersLayout({ children }: { children: React.ReactNode }): React.ReactNode {
  const { user, loading } = useAuth();
  const t = useIntlayer('adminUsersPage');
  const adminPage = useIntlayer('adminPage');
  const health = useIntlayer('adminHealthPage');

  if (loading) {
    return null;
  }
  if (user?.role === 'admin') {
    return children;
  }
  return (
    <Container maxWidth="md" sx={{ mt: 4, mb: 4, px: { xs: 2, md: 4 } }}>
      <AdminHeader back={{ href: '/admin', label: adminPage.title }} title={t.title} />
      <Alert severity="info">{health.notAdmin}</Alert>
    </Container>
  );
}
