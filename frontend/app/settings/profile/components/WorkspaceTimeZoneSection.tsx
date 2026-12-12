'use client';

import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useMemo, useState } from 'react';
import { ChevronDown } from '@/app/components/icons';
import { Alert } from '@/app/components/ui/alert';
import { useIntlayer, useLocale } from '@/app/i18n';
import { formatTimeZoneLabel } from '@/app/lib/timezone';
import { TimeZoneDrawer } from '@/app/settings/profile/components/TimeZoneDrawer';
import { useWorkspaceTimeZone } from '@/app/settings/profile/hooks/useWorkspaceTimeZone';
import { resolveTimeZoneOptions, type TimeZoneOption } from '@/app/settings/profile/profileHelpers';
import { tokens } from '@/lib/theme-tokens';

/** Settings → Data → Time zone: the zone the workspace's days are cut in. */
export function WorkspaceTimeZoneSection() {
  const t = useIntlayer('workspaceTimeZoneSection');
  const { locale } = useLocale();
  const { zone, canEdit, saving, error, saved, save } = useWorkspaceTimeZone(t.saveError.value);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const zones = useMemo(() => resolveTimeZoneOptions(), []);

  // Naming ~400 zones costs a moment on a cold ICU, so the list is built when the drawer opens.
  const options = useMemo<TimeZoneOption[]>(() => {
    if (!open) return [];
    const query = search.trim().toLowerCase();
    const all = [
      { value: '', label: t.auto.value },
      ...zones.map(name => ({ value: name, label: formatTimeZoneLabel(name, locale) })),
    ];
    return query ? all.filter(option => option.label.toLowerCase().includes(query)) : all;
  }, [open, search, zones, locale, t]);

  const current = zone ? formatTimeZoneLabel(zone, locale) : t.auto.value;
  const close = () => {
    setOpen(false);
    setSearch('');
  };

  return (
    <Stack spacing={1}>
      {error ? <Alert variant="error">{error}</Alert> : null}
      {saved ? <Alert variant="success">{t.saved.value}</Alert> : null}
      <Typography
        component="label"
        id="workspace-time-zone-label"
        htmlFor="workspace-time-zone"
        variant="body2"
      >
        {t.label.value}
      </Typography>
      <Box
        component="button"
        id="workspace-time-zone"
        type="button"
        disabled={!canEdit || saving}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-labelledby="workspace-time-zone-label workspace-time-zone"
        sx={{
          display: 'flex',
          minHeight: 40,
          width: '100%',
          maxWidth: 520,
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 1,
          borderRadius: tokens.radius.md,
          border: '1px solid',
          borderColor: 'divider',
          bgcolor: 'background.paper',
          px: 1.5,
          py: 1,
          fontSize: 14,
          textAlign: 'left',
          color: 'text.primary',
          cursor: 'pointer',
          transition: 'border-color 0.2s',
          '&:hover:not(:disabled)': { borderColor: 'primary.main' },
          '&:disabled': { cursor: 'default', color: 'text.secondary' },
        }}
      >
        <span>{current}</span>
        <Box sx={{ display: 'flex', color: 'text.secondary' }}>
          <ChevronDown size={16} />
        </Box>
      </Box>
      {zone ? null : (
        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
          {t.autoHelp.value}
        </Typography>
      )}
      <TimeZoneDrawer
        isOpen={open}
        onClose={close}
        search={search}
        onSearchChange={setSearch}
        options={options}
        selectedValue={zone}
        onSelect={value => {
          close();
          if (value !== zone) void save(value);
        }}
        labels={{ title: t.title.value, placeholder: t.title.value, help: t.help.value }}
      />
    </Stack>
  );
}
