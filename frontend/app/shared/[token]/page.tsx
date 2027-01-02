'use client';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Container,
  Paper,
  TextField,
  Typography,
} from '@mui/material';
import { useParams } from 'next/navigation';
import { Download as DownloadIcon, Lock as LockIcon } from '@/app/components/icons';
import { useIntlayer, useLocale } from '@/app/i18n';
import { resolveLocaleTag } from '@/app/lib/user-format';
import { formatStoredDateWithOptions } from '@/app/lib/user-format-store';
import TransactionsView from '../../components/TransactionsView';
import { useSharedFile } from './use-shared-file';

/**
 * Public page for accessing shared files
 */
export default function SharedFilePage() {
  const params = useParams();
  const token = params.token as string;
  const t = useIntlayer('sharedFilePage');
  const { locale } = useLocale();
  const {
    access,
    loading,
    error,
    needsPassword,
    password,
    setPassword,
    submitPassword: handlePasswordSubmit,
    download: handleDownload,
  } = useSharedFile(token);

  const getPermissionLabel = (permission: string): string => {
    switch (permission) {
      case 'view':
        return t.permission.view.value;
      case 'download':
        return t.permission.download.value;
      case 'edit':
        return t.permission.edit.value;
      default:
        return permission;
    }
  };

  const formatDate = (dateString: string): string => {
    const date = new Date(dateString);
    return formatStoredDateWithOptions(
      date,
      { year: 'numeric', month: 'long', day: 'numeric' },
      resolveLocaleTag(locale),
    );
  };

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  if (loading) {
    return (
      <Container maxWidth="lg" sx={{ mt: 8, mb: 4 }}>
        <Typography align="center">{t.loading}</Typography>
      </Container>
    );
  }

  if (needsPassword) {
    return (
      <Container maxWidth="sm" sx={{ mt: 8, mb: 4 }}>
        <Paper sx={{ p: 4 }}>
          <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3 }}>
            <LockIcon size={64} style={{ color: 'var(--mui-palette-primary-main)' }} />
            <Typography variant="h5" align="center">
              {t.protected.title}
            </Typography>
            <Typography
              variant="body1"
              align="center"
              sx={{
                color: 'text.secondary',
              }}
            >
              {t.protected.subtitle}
            </Typography>

            {error && (
              <Alert severity="error" sx={{ width: '100%' }}>
                {error}
              </Alert>
            )}

            <TextField
              fullWidth
              label={t.protected.passwordLabel.value}
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              onKeyPress={e => {
                if (e.key === 'Enter') handlePasswordSubmit();
              }}
            />

            <Button
              fullWidth
              variant="contained"
              size="large"
              onClick={handlePasswordSubmit}
              disabled={!password}
            >
              {t.protected.open}
            </Button>
          </Box>
        </Paper>
      </Container>
    );
  }

  if (error || !access) {
    return (
      <Container maxWidth="lg" sx={{ mt: 8, mb: 4 }}>
        <Alert severity="error">{error || t.errors.notFound.value}</Alert>
      </Container>
    );
  }

  const { statement, transactions, permission, canDownload } = access;
  // A view-only link never carries the rows, so it has no count to show either.
  const rowsShared = permission !== 'view';

  return (
    <Container maxWidth="xl" sx={{ mt: 4, mb: 4 }}>
      {/* Header */}
      <Box sx={{ mb: 3 }}>
        <Typography variant="h4" component="h1" gutterBottom sx={{ overflowWrap: 'anywhere' }}>
          {statement.fileName}
        </Typography>
        {/* On a phone the badges wrap and Download takes a full-width line of its own. */}
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
          <Chip
            label={t.header.badge.value}
            size="small"
            sx={{ bgcolor: 'var(--primary-50)', color: 'var(--link)' }}
          />
          <Chip label={statement.bankName} size="small" variant="outlined" />
          <Chip
            label={`${t.permission.prefix.value}: ${getPermissionLabel(permission)}`}
            size="small"
          />
          {canDownload && (
            <Button
              variant="contained"
              size="small"
              startIcon={<DownloadIcon size={18} />}
              onClick={handleDownload}
              sx={{
                ml: { xs: 0, sm: 'auto' },
                width: { xs: '100%', sm: 'auto' },
                minHeight: { xs: 40, sm: 'auto' },
                mt: { xs: 1, sm: 0 },
              }}
            >
              {t.header.download}
            </Button>
          )}
        </Box>
      </Box>

      {/* File info */}
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: {
            xs: '1fr',
            md: 'repeat(4, 1fr)',
          },
          gap: 2,
          mb: 3,
        }}
      >
        <Card>
          <CardContent>
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
              }}
            >
              {t.cards.bank}
            </Typography>
            <Typography variant="h6">{statement.bankName}</Typography>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
              }}
            >
              {t.cards.fileSize}
            </Typography>
            <Typography variant="h6">{formatFileSize(statement.fileSize)}</Typography>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
              }}
            >
              {t.cards.transactions}
            </Typography>
            <Typography variant="h6">
              {rowsShared ? transactions.length : t.cards.dash.value}
            </Typography>
            {!rowsShared && (
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {t.cards.transactionsHidden}
              </Typography>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
              }}
            >
              {t.cards.account}
            </Typography>
            <Typography variant="h6">{statement.accountNumber || t.cards.dash.value}</Typography>
          </CardContent>
        </Card>
      </Box>

      {/* Transactions */}
      {transactions.length > 0 ? (
        <Box>
          <Typography variant="h6" gutterBottom>
            {t.transactionsTitle}
          </Typography>
          <TransactionsView transactions={transactions} />
        </Box>
      ) : (
        <Alert severity="info">
          {rowsShared ? t.errors.noTransactions : t.errors.noTransactionsAccess}
        </Alert>
      )}
    </Container>
  );
}
