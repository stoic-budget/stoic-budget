'use client';

import { Box, TextField, Typography } from '@mui/material';
import { useState } from 'react';
import { Plus, Send, Trash2 } from '@/app/components/icons';
import { Button } from '@/app/components/ui/button';
import { EmptyState } from '@/app/components/ui/EmptyState';
import { useIntlayer } from '@/app/i18n';
import { useWebhookSubscriptions, type WebhookEventName } from './useWebhooks';
import { WebhookDeliveryLog } from './WebhookDeliveryLog';
import { WebhookEventPicker } from './WebhookEventPicker';
import { EVENT_LABEL_KEY, isWebhookEventName } from './webhook-events';
import { FormCard, IconAction, RowList } from './webhook-ui';

const MIN_SECRET = 16;

/** Subscriptions that send the workspace's events to another URL. */
export function OutboundTab(): React.JSX.Element {
  const t = useIntlayer('webhooksDrawer');
  const { subscriptions, loading, create, remove, testPing } = useWebhookSubscriptions();
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [secret, setSecret] = useState('');
  const [events, setEvents] = useState<WebhookEventName[]>([]);
  const [openDeliveries, setOpenDeliveries] = useState<string | null>(null);

  const eventLabel = (event: string) =>
    isWebhookEventName(event) ? t.events[EVENT_LABEL_KEY[event]].value : event;
  const toggleEvent = (value: WebhookEventName) =>
    setEvents(prev => (prev.includes(value) ? prev.filter(e => e !== value) : [...prev, value]));
  const secretShort = secret.length > 0 && secret.length < MIN_SECRET;
  const complete =
    Boolean(name.trim() && url.trim()) && secret.length >= MIN_SECRET && events.length > 0;

  const closeForm = () => {
    setShowForm(false);
    setName('');
    setUrl('');
    setSecret('');
    setEvents([]);
  };
  const handleCreate = async () => {
    if (!complete) return;
    await create({ name: name.trim(), url: url.trim(), secret, events });
    closeForm();
  };

  const newButton = (
    <Button variant="outline" size="sm" onClick={() => setShowForm(true)}>
      {t.newSubscription}
    </Button>
  );

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
      <Typography sx={{ fontSize: 13, color: 'var(--text-muted)' }}>{t.outboundHint}</Typography>

      {loading ? (
        <Typography sx={{ fontSize: 13, color: 'var(--text-muted)' }}>{t.loading}</Typography>
      ) : subscriptions.length === 0 ? (
        showForm ? null : (
          <EmptyState
            compact
            icon={<Send size={24} />}
            description={t.noSubscriptions}
            action={newButton}
          />
        )
      ) : (
        <RowList>
          {subscriptions.map(sub => (
            <Box
              key={sub.id}
              sx={{ display: 'flex', flexDirection: 'column', gap: 1, p: '12px 12px 12px 16px' }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography sx={{ fontSize: 14, fontWeight: 500, color: 'var(--foreground)' }}>
                    {sub.name}
                  </Typography>
                  <Typography
                    sx={{
                      fontSize: 12,
                      color: 'var(--text-muted)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {sub.url}
                  </Typography>
                </Box>
                <Button variant="ghost" size="sm" onClick={() => void testPing(sub.id)}>
                  {t.test}
                </Button>
                <IconAction label={t.delete.value} danger onClick={() => void remove(sub.id)}>
                  <Trash2 size={14} />
                </IconAction>
              </Box>
              <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
                {sub.events.map(evt => (
                  <Box
                    key={evt}
                    sx={{
                      px: 1,
                      py: '2px',
                      borderRadius: '6px',
                      background: 'var(--surface-soft)',
                      color: 'var(--text-muted)',
                      fontSize: 12,
                    }}
                  >
                    {eventLabel(evt)}
                  </Box>
                ))}
              </Box>
              <Box>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-expanded={openDeliveries === sub.id}
                  onClick={() => setOpenDeliveries(open => (open === sub.id ? null : sub.id))}
                >
                  {t.deliveries}
                </Button>
              </Box>
              {openDeliveries === sub.id ? <WebhookDeliveryLog subscriptionId={sub.id} /> : null}
            </Box>
          ))}
        </RowList>
      )}

      {showForm ? (
        <FormCard>
          <TextField
            size="small"
            label={t.name}
            value={name}
            onChange={e => setName(e.target.value)}
          />
          <TextField
            size="small"
            label="URL"
            value={url}
            onChange={e => setUrl(e.target.value)}
            placeholder="https://example.com/hook"
          />
          <TextField
            size="small"
            label={t.secret}
            value={secret}
            onChange={e => setSecret(e.target.value)}
            error={secretShort}
            helperText={secretShort ? t.secretTooShort : ''}
          />
          <Box>
            <Typography sx={{ fontSize: 13, color: 'var(--text-muted)', mb: 0.75 }}>
              {t.eventsLabel}
            </Typography>
            <WebhookEventPicker selected={events} onToggle={toggleEvent} />
          </Box>
          <Box sx={{ display: 'flex', gap: 1 }}>
            <Button size="sm" disabled={!complete} onClick={() => void handleCreate()}>
              <Plus size={14} aria-hidden />
              {t.create}
            </Button>
            <Button variant="ghost" size="sm" onClick={closeForm}>
              {t.cancel}
            </Button>
          </Box>
        </FormCard>
      ) : subscriptions.length > 0 ? (
        <Box>{newButton}</Box>
      ) : null}
    </Box>
  );
}
