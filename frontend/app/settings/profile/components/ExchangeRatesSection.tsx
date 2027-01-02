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
import { getQueryClient } from '@/app/lib/query-client';
import { apiQueryDecoded, type ContractInput } from '@/app/lib/query-fn-schema';
import { formatStoredDate } from '@/app/lib/user-format-store';
import { readTypedRate } from './exchange-rate-input';

type Tx = (path: string[]) => string;

const keyOf = (item: { currency: string; to?: string }) =>
  item.to ? `${item.currency}-${item.to}` : item.currency;

/**
 * The listed rows, plus a row for each pair the link asked for that the list does not carry:
 * `need=USD-EUR,KZT` is USD into EUR, and KZT into the workspace currency.
 */
function withLinkedPairs(coverage: Coverage, linked: string): Coverage['currencies'] {
  const listed = new Set(coverage.currencies.map(keyOf));
  const asked = linked
    .split(',')
    .filter(code => /^[A-Z]{3}(-[A-Z]{3})?$/.test(code))
    .map(code => {
      const [currency, to] = code.split('-');
      return to === coverage.currency ? { currency } : { currency, to };
    })
    .filter(pair => pair.currency !== (pair.to ?? coverage.currency) && !listed.has(keyOf(pair)));
  return [
    ...asked.map(pair => ({
      ...pair,
      rate: null,
      rateDate: null,
      stale: false,
      rows: 0,
      firstMissingDay: null,
    })),
    ...coverage.currencies,
  ];
}

interface Coverage {
  currency: string;
  today: string;
  currencies: Array<{
    currency: string;
    /** Absent when the figure needs it in the workspace currency. */
    to?: string;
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
  // A "Set a rate for {day}" link names the day the rate must cover, and the pairs it needs.
  const params = useSearchParams();
  const linkedDay = params?.get('day') ?? '';
  const linkedPairs = params?.get('need') ?? '';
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
    days[keyOf(item)] ??
    [/^\d{4}-\d{2}-\d{2}$/.test(linkedDay) ? linkedDay : null, item.firstMissingDay]
      .filter(day => day !== null)
      .sort()[0] ??
    coverage?.today ??
    '';

  // A rate that reads two ways, or not at all, is said so under its field and never sent.
  const unreadable = (item: Coverage['currencies'][number]): boolean =>
    Boolean(drafts[keyOf(item)]?.trim()) && readTypedRate(drafts[keyOf(item)] ?? '') === null;

  const save = async (item: Coverage['currencies'][number], date: string) => {
    const key = keyOf(item);
    const rate = readTypedRate(drafts[key] ?? '');
    if (!coverage || rate === null) return;
    setSaving(key);
    try {
      await apiClient.post('/exchange-rates/manual', {
        from: item.currency,
        to: item.to ?? coverage.currency,
        rate,
        date,
      } satisfies ContractInput<'ManualRateBody'>);
      toast.success(tx(['exchangeRatesCard', 'saved']));
      setDrafts(current => ({ ...current, [key]: '' }));
      // Back to the default: the next day still without a rate, if one is left.
      setDays(({ [key]: _saved, ...rest }) => rest);
      // A rate moves figures on any page: none may keep its cached dash for the stale time.
      void getQueryClient().invalidateQueries();
      await load();
    } catch {
      toast.error(tx(['exchangeRatesCard', 'failed']));
    } finally {
      setSaving(null);
    }
  };

  if (!Array.isArray(coverage?.currencies)) return null;
  const items = withLinkedPairs(coverage, linkedPairs);
  if (items.length === 0) {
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
      {items.map(item => (
        <Box
          key={keyOf(item)}
          data-testid={`rate-row-${keyOf(item)}`}
          sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5 }}
        >
          <Typography
            variant="body2"
            sx={{
              fontWeight: 500,
              minWidth: 56,
            }}
          >
            {item.to ? `${item.currency} → ${item.to}` : item.currency}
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
              : `1 ${item.currency} = ${formatRate(item.rate)} ${item.to ?? coverage.currency}${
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
              onChange={date => setDays(current => ({ ...current, [keyOf(item)]: date }))}
            />
          </Box>
          <TextField
            size="small"
            label={tx(['exchangeRatesCard', 'colRate']).replace(
              '{{currency}}',
              item.to ?? coverage.currency,
            )}
            value={drafts[keyOf(item)] ?? ''}
            onChange={event =>
              setDrafts(current => ({ ...current, [keyOf(item)]: event.target.value }))
            }
            error={unreadable(item)}
            helperText={unreadable(item) ? tx(['exchangeRatesCard', 'rateUnreadable']) : undefined}
            sx={{ width: 160 }}
            slotProps={{
              htmlInput: { inputMode: 'decimal' },
            }}
          />
          <Button
            size="small"
            variant="outlined"
            disabled={
              saving === keyOf(item) ||
              !drafts[keyOf(item)]?.trim() ||
              unreadable(item) ||
              !dayFor(item)
            }
            onClick={() => void save(item, dayFor(item))}
          >
            {tx(['exchangeRatesCard', 'setRate'])}
          </Button>
        </Box>
      ))}
    </Stack>
  );
}
