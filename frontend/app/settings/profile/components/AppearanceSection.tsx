'use client';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { Alert } from '@/app/components/ui/alert';
import { Spinner } from '@/app/components/ui/spinner';
import { useSystemReducesMotion } from '@/app/lib/appearance-preferences';
import type { ThemePreference } from '@/app/lib/theme-preference';
import type { UiDensity } from '@/app/theme';

type Tx = (path: string[]) => string;

type ThemeProps = {
  t: {
    appearanceCard: {
      themeLabel: { value: string };
      themeHelp: { value: string };
      light: { value: string };
      dark: { value: string };
      active: { value: string };
      followsSystem: { value: string };
    };
  };
  tx: Tx;
  appearanceMessage: string | null;
  appearanceError: string | null;
  appearanceLoading: boolean;
  themePreference: ThemePreference;
  handleThemePreferenceChange: (nextTheme: ThemePreference) => void | Promise<void>;
};

/** Theme picker; sits at the top of the General tab, so it also carries the appearance feedback. */
export function ThemeSection({
  t,
  tx,
  appearanceMessage,
  appearanceError,
  appearanceLoading,
  themePreference,
  handleThemePreferenceChange,
}: ThemeProps) {
  return (
    <Stack spacing={2}>
      {appearanceMessage ? <Alert variant="success">{appearanceMessage}</Alert> : null}
      {appearanceError ? <Alert variant="error">{appearanceError}</Alert> : null}

      <Card variant="outlined">
        <Box sx={{ px: 2, pt: 2, pb: 0 }}>
          <Typography
            variant="subtitle1"
            sx={{
              fontWeight: 500,
            }}
          >
            {t.appearanceCard.themeLabel.value}
          </Typography>
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
            }}
          >
            {t.appearanceCard.themeHelp.value}
          </Typography>
        </Box>
        <CardContent>
          <Stack spacing={2}>
            <TextField
              select
              size="small"
              value={themePreference}
              onChange={event =>
                void handleThemePreferenceChange(event.target.value as ThemePreference)
              }
              slotProps={{ htmlInput: { 'aria-label': t.appearanceCard.themeLabel.value } }}
              sx={{ maxWidth: 320 }}
            >
              <MenuItem value="light">{t.appearanceCard.light.value}</MenuItem>
              <MenuItem value="dark">{t.appearanceCard.dark.value}</MenuItem>
              <MenuItem value="system">{tx(['appearanceCard', 'system'])}</MenuItem>
            </TextField>
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
              }}
            >
              {t.appearanceCard.followsSystem.value}
            </Typography>
            {appearanceLoading ? (
              <Box
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1,
                  fontSize: 14,
                  color: 'text.secondary',
                }}
              >
                <Spinner size={16} />
                <span>{t.appearanceCard.active.value}</span>
              </Box>
            ) : null}
          </Stack>
        </CardContent>
      </Card>
    </Stack>
  );
}

type Props = {
  tx: Tx;
  density: UiDensity;
  setDensity: (value: UiDensity) => void;
  reduceMotion: boolean;
  setReduceMotion: (value: boolean) => void;
  showDailyQuote: boolean;
  setShowDailyQuote: (value: boolean) => void;
  roundAmounts: boolean;
  setRoundAmounts: (value: boolean) => void;
};

export function AppearanceSection({
  tx,
  density,
  setDensity,
  reduceMotion,
  setReduceMotion,
  showDailyQuote,
  setShowDailyQuote,
  roundAmounts,
  setRoundAmounts,
}: Props) {
  // The switch keeps storing the app's own choice; the OS setting reduces motion on top of it.
  const systemReducesMotion = useSystemReducesMotion();
  return (
    <Stack spacing={2}>
      <Box>
        <Typography
          variant="subtitle1"
          sx={{
            fontWeight: 500,
          }}
        >
          {tx(['appearanceCard', 'densityLabel'])}
        </Typography>
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
          }}
        >
          {tx(['appearanceCard', 'densityHelp'])}
        </Typography>
      </Box>
      <TextField
        select
        size="small"
        value={density}
        onChange={event => setDensity(event.target.value as UiDensity)}
        sx={{ maxWidth: 320 }}
      >
        <MenuItem value="comfortable">{tx(['appearanceCard', 'densityComfortable'])}</MenuItem>
        <MenuItem value="compact">{tx(['appearanceCard', 'densityCompact'])}</MenuItem>
      </TextField>

      <FormControlLabel
        control={
          <Switch checked={reduceMotion} onChange={(_event, value) => setReduceMotion(value)} />
        }
        label={
          <Stack spacing={0.25}>
            <Typography
              variant="body2"
              sx={{
                fontWeight: 500,
              }}
            >
              {tx(['appearanceCard', 'reduceMotionLabel'])}
            </Typography>
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
              }}
            >
              {tx(['appearanceCard', 'reduceMotionHelp'])}
            </Typography>
            {systemReducesMotion ? (
              <Typography
                variant="caption"
                sx={{
                  color: 'text.secondary',
                }}
              >
                {tx(['appearanceCard', 'reduceMotionSystemNote'])}
              </Typography>
            ) : null}
          </Stack>
        }
      />

      <FormControlLabel
        control={
          <Switch checked={showDailyQuote} onChange={(_event, value) => setShowDailyQuote(value)} />
        }
        label={
          <Stack spacing={0.25}>
            <Typography
              variant="body2"
              sx={{
                fontWeight: 500,
              }}
            >
              {tx(['appearanceCard', 'dailyQuoteLabel'])}
            </Typography>
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
              }}
            >
              {tx(['appearanceCard', 'dailyQuoteHelp'])}
            </Typography>
          </Stack>
        }
      />

      <FormControlLabel
        control={
          <Switch checked={roundAmounts} onChange={(_event, value) => setRoundAmounts(value)} />
        }
        label={
          <Stack spacing={0.25}>
            <Typography
              variant="body2"
              sx={{
                fontWeight: 500,
              }}
            >
              {tx(['appearanceCard', 'roundAmountsLabel'])}
            </Typography>
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
              }}
            >
              {tx(['appearanceCard', 'roundAmountsHelp'])}
            </Typography>
          </Stack>
        }
      />
    </Stack>
  );
}
