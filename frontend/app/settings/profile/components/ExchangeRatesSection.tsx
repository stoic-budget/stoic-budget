'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import CustomDatePicker from '@/app/components/CustomDatePicker';
import { useLocale } from '@/app/i18n';
import apiClient from '@/app/lib/api';
import { apiQueryDecoded, type ContractInput } from '@/app/lib/query-fn-schema';
import { formatStoredDate } from '@/app/lib/user-format-store';

type Tx = (path: string[]) => string;

interface Coverage {
  currency: string;
  today: string;
  currencies: Array<{
    currency: string;
    rate: number | null;
    rateDate: string | null;
    stale: boolean;
    rows: number;
    firstMissingDay: string | null;
  }>;
  missing: string[];
}

/** Which currencies the workspace's rows carry, whether a rate exists, and a way to set one by hand. */
export function ExchangeRatesSection({ tx }: { tx: Tx }) {
  const [coverage, setCoverage] = useState<Coverage | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [days, setDays] = useState<Record<string, string>>({});
  // A "Set a rate for {day}" link names the day the rate must cover.
  const linkedDay = useSearchParams()?.get('day') ?? '';
  const { locale } = useLocale();
  const formatRate = (rate: number) =>
    new Intl.NumberFormat(locale, { maximumFractionDigits: 6 }).format(rate);

  const load = async () => {
    await apiQueryDecoded({ url: '/exchange-rates/coverage', contract: 'ExchangeRateCoverage' })
      .then(setCoverage)
      .catch(() => setCoverage(null));
  };
  useEffect(() => {
    void load();
  }, []);

  // The earlier of the linked day and the first day a row still lacks a rate: a rate reaches
  // every later day, so a link named for a later figure must not leave an earlier row without one.
  const dayFor = (item: Coverage['currencies'][number]) =>
    days[item.currency] ??
    [/^\d{4}-\d{2}-\d{2}$/.test(linkedDay) ? linkedDay : null, item.firstMissingDay]
      .filter(day => day !== null)
      .sort()[0] ??
    coverage?.today ??
    '';

  const save = async (currency: string, date: string) => {
    const rate = Number((drafts[currency] ?? '').replace(',', '.'));
    if (!(coverage && Number.isFinite(rate)) || rate <= 0) return;
    setSaving(currency);
    try {
      await apiClient.post('/exchange-rates/manual', {
        from: currency,
        to: coverage.currency,
        rate,
        date,
      } satisfies ContractInput<'ManualRateBody'>);
      toast.success(tx(['exchangeRatesCard', 'saved']));
      setDrafts(current => ({ ...current, [currency]: '' }));
      // Back to the default: the next day still without a rate, if one is left.
      setDays(({ [currency]: _saved, ...rest }) => rest);
      await load();
    } catch {
      toast.error(tx(['exchangeRatesCard', 'failed']));
    } finally {
      setSaving(null);
    }
  };

  if (!Array.isArray(coverage?.currencies)) return null;
  if (coverage.currencies.length === 0) {
    return (
      <Typography
        variant="body2"
        sx={{
          color: 'text.secondary',
        }}
      >
        {tx(['exchangeRatesCard', 'empty'])}
      </Typography>
    );
  }

  return (
    <Stack spacing={1.5}>
      {coverage.currencies.map(item => (
        <Box
          key={item.currency}
          data-testid={`rate-row-${item.currency}`}
          sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5 }}
        >
          <Typography
            variant="body2"
            sx={{
              fontWeight: 600,
              width: 56,
            }}
          >
            {item.currency}
          </Typography>
          <Typography
            variant="caption"
            sx={{
              color: 'text.secondary',
              width: 90,
            }}
          >
            {item.rows} {tx(['exchangeRatesCard', 'colRows'])}
          </Typography>
          <Typography
            variant="body2"
            sx={{
              flex: 1,
              minWidth: 160,
              color: item.rate === null ? 'var(--attention)' : 'text.primary',
            }}
          >
            {item.rate === null
              ? tx(['exchangeRatesCard', 'missing'])
              : `1 ${item.currency} = ${formatRate(item.rate)} ${coverage.currency}${
                  item.rateDate && item.stale
                    ? ` · ${tx(['exchangeRatesCard', 'stale']).replace('{{date}}', item.rateDate)}`
                    : ''
                }`}
            {item.rate !== null && item.firstMissingDay
              ? ` · ${tx(['exchangeRatesCard', 'missing'])}: ${formatStoredDate(item.firstMissingDay)}`
              : ''}
          </Typography>
          <Box sx={{ width: 170 }}>
            <CustomDatePicker
              label={tx(['exchangeRatesCard', 'colDate'])}
              value={dayFor(item)}
              maxDate={coverage.today}
              onChange={date => setDays(current => ({ ...current, [item.currency]: date }))}
            />
          </Box>
          <TextField
            size="small"
            label={tx(['exchangeRatesCard', 'colRate']).replace('{{currency}}', coverage.currency)}
            value={drafts[item.currency] ?? ''}
            onChange={event =>
              setDrafts(current => ({ ...current, [item.currency]: event.target.value }))
            }
            sx={{ width: 160 }}
            slotProps={{
              htmlInput: { inputMode: 'decimal' },
            }}
          />
          <Button
            size="small"
            variant="outlined"
            disabled={saving === item.currency || !drafts[item.currency] || !dayFor(item)}
            onClick={() => void save(item.currency, dayFor(item))}
          >
            {tx(['exchangeRatesCard', 'setRate'])}
          </Button>
        </Box>
      ))}
    </Stack>
  );
}
