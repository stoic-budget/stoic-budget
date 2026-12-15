'use client';

import { Box, TextField, Typography } from '@mui/material';
import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Plus, Trash2, Webhook } from '@/app/components/icons';
import { Button } from '@/app/components/ui/button';
import { EmptyState } from '@/app/components/ui/EmptyState';
import { useIntlayer } from '@/app/i18n';
import { apiBaseUrl } from '@/app/lib/api';
import { copyText } from '@/app/lib/copy-text';
import { type EndpointDefaults, EndpointDefaultsFields } from './EndpointDefaultsFields';
import { NewEndpointToken } from './NewEndpointToken';
import { useWebhookEndpoints } from './useWebhooks';
import { FormCard, IconAction, RowList, StatusDot } from './webhook-ui';
import { inboundWebhookUrls } from './webhook-urls';

const NO_DEFAULTS: EndpointDefaults = { defaultWalletId: null, defaultBranchId: null };

/** Endpoints other tools upload statements and receipts to. */
export function InboundTab(): React.JSX.Element {
  const t = useIntlayer('webhooksDrawer');
  const { endpoints, loading, newToken, setNewToken, create, remove, toggle } =
    useWebhookEndpoints();
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [defaults, setDefaults] = useState<EndpointDefaults>(NO_DEFAULTS);
  const newTokenUrls = useMemo(
    () =>
      newToken && typeof window !== 'undefined'
        ? inboundWebhookUrls(apiBaseUrl, window.location.origin, newToken)
        : null,
    [newToken],
  );

  const closeForm = () => {
    setShowForm(false);
    setName('');
    setDefaults(NO_DEFAULTS);
  };
  const handleCreate = async () => {
    if (!name.trim()) return;
    await create({ name: name.trim(), ...defaults });
    closeForm();
  };
  const handleCopy = (value: string) =>
    void copyText(value, () => toast.success(t.toasts.tokenCopied.value));

  const newButton = (
    <Button variant="outline" size="sm" onClick={() => setShowForm(true)}>
      {t.newEndpoint}
    </Button>
  );

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
      <Typography sx={{ fontSize: 13, color: 'var(--text-muted)' }}>{t.inboundHint}</Typography>

      {newToken ? (
        <NewEndpointToken
          token={newToken}
          urls={newTokenUrls}
          onCopy={handleCopy}
          onDismiss={() => setNewToken(null)}
        />
      ) : null}

      {loading ? (
        <Typography sx={{ fontSize: 13, color: 'var(--text-muted)' }}>{t.loading}</Typography>
      ) : endpoints.length === 0 ? (
        showForm ? null : (
          <EmptyState
            compact
            icon={<Webhook size={24} />}
            description={t.noEndpoints}
            action={newButton}
          />
        )
      ) : (
        <RowList>
          {endpoints.map(ep => (
            <Box
              key={ep.id}
              sx={{ display: 'flex', alignItems: 'center', gap: 1, p: '12px 12px 12px 16px' }}
            >
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography sx={{ fontSize: 14, fontWeight: 500, color: 'var(--foreground)' }}>
                  {ep.name}
                </Typography>
                <Typography
                  sx={{ fontSize: 12, color: 'var(--text-muted)', fontFamily: 'monospace' }}
                >
                  {ep.tokenPreview}
                </Typography>
              </Box>
              <StatusDot
                on={ep.isActive}
                label={ep.isActive ? t.active : t.paused}
                onClick={() => void toggle(ep.id, ep.isActive)}
              />
              <IconAction label={t.delete.value} danger onClick={() => void remove(ep.id)}>
                <Trash2 size={14} />
              </IconAction>
            </Box>
          ))}
        </RowList>
      )}

      {showForm ? (
        <FormCard>
          <TextField
            size="small"
            label={t.endpointName}
            value={name}
            onChange={e => setName(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') void handleCreate();
            }}
            autoFocus
          />
          <EndpointDefaultsFields value={defaults} onChange={setDefaults} />
          <Box sx={{ display: 'flex', gap: 1 }}>
            <Button size="sm" onClick={() => void handleCreate()}>
              <Plus size={14} aria-hidden />
              {t.create}
            </Button>
            <Button variant="ghost" size="sm" onClick={closeForm}>
              {t.cancel}
            </Button>
          </Box>
        </FormCard>
      ) : endpoints.length > 0 ? (
        <Box>{newButton}</Box>
      ) : null}
    </Box>
  );
}
