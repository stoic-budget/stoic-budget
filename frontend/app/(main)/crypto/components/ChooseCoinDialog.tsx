'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Skeleton from '@mui/material/Skeleton';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import type React from 'react';
import { useState } from 'react';
import toast from 'react-hot-toast';
import { ModalFooter, ModalShell } from '@/app/components/ui/modal-shell';
import { useIntlayer, useLocale } from '@/app/i18n';
import { getApiErrorMessage } from '@/app/lib/api-error';
import { tokens } from '@/lib/theme-tokens';
import { tickerMismatchOf, useChooseCoin, useCoinCandidates } from '../hooks/useCoinChoice';
import { CoinCandidateList } from './CoinCandidateList';

const LABEL_ON_TOP = { inputLabel: { shrink: true } } as const;
const fill = (template: string, values: Record<string, string>) =>
  template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key] ?? '');

/**
 * Which coin an exchange's ticker means. The coins carrying the ticker come first; "Not in
 * the list" searches by name, which is how a renamed coin is found (the files' TON is GRAM
 * on CoinGecko). A coin whose own ticker differs asks before it is taken. Closing it at any
 * point loses nothing: the rows keep waiting for a coin.
 */
export function ChooseCoinDialog({
  ticker,
  onClose,
}: {
  ticker: string;
  onClose: () => void;
}): React.JSX.Element {
  const t = useIntlayer('cryptoCoinPicker');
  const { locale } = useLocale();
  const [byName, setByName] = useState(false);
  const [draft, setDraft] = useState('');
  const [name, setName] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  /** The coin's real name and ticker, once the backend said they differ from the file's. */
  const [asking, setAsking] = useState<{ name: string; symbol: string } | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const candidates = useCoinCandidates(byName && !name ? null : ticker, byName ? name : null);
  const choosing = useChooseCoin();
  const list = candidates.data?.candidates ?? [];

  const select = (id: string | null) => {
    setSelected(id);
    setAsking(null);
    setRefusal(null);
  };

  const searchName = () => {
    const query = draft.trim();
    if (query.length < 2) return;
    setName(query);
    select(null);
  };

  const choose = async (tickerDiffers?: true) => {
    if (!selected) return;
    setRefusal(null);
    try {
      const chosen = await choosing.mutateAsync({ ticker, coingeckoId: selected, tickerDiffers });
      toast.success(fill(t.chosen.value, { ticker, name: chosen.name }));
      onClose();
    } catch (error) {
      const mismatch = tickerDiffers ? null : tickerMismatchOf(error);
      if (mismatch) setAsking(mismatch);
      else setRefusal(getApiErrorMessage(error));
    }
  };

  const empty = byName ? t.nothingFound.value : t.noCandidates.value;
  return (
    <ModalShell
      isOpen
      onClose={onClose}
      title={fill(t.title.value, { ticker })}
      size="sm"
      demoNotice={false}
      footer={
        <ModalFooter
          onCancel={asking ? () => setAsking(null) : onClose}
          cancelText={asking ? t.back.value : t.close.value}
          onConfirm={() => void choose(asking ? true : undefined)}
          confirmText={asking ? t.useAnyway.value : t.use.value}
          isConfirmLoading={choosing.isPending}
          isConfirmDisabled={!selected || choosing.isPending}
        />
      }
    >
      <Typography variant="body2" sx={{ color: 'var(--text-muted)', mb: 2 }}>
        {fill(t.intro.value, { ticker })}
      </Typography>

      {byName && (
        <Box
          component="form"
          onSubmit={event => {
            event.preventDefault();
            searchName();
          }}
          sx={{ display: 'flex', gap: 1, alignItems: 'flex-end', mb: 2 }}
        >
          <TextField
            autoFocus
            fullWidth
            size="small"
            label={t.nameLabel.value}
            value={draft}
            onChange={event => setDraft(event.target.value)}
            slotProps={{ ...LABEL_ON_TOP, htmlInput: { maxLength: 50 } }}
          />
          <Button type="submit" variant="outlined" disabled={draft.trim().length < 2}>
            {t.search}
          </Button>
        </Box>
      )}

      {candidates.isFetching && (
        <Box aria-busy="true" sx={{ display: 'grid', gap: 1 }}>
          <Skeleton variant="rounded" height={54} sx={{ borderRadius: tokens.radius.md }} />
          <Skeleton variant="rounded" height={54} sx={{ borderRadius: tokens.radius.md }} />
        </Box>
      )}
      {candidates.isError && !candidates.isFetching && (
        <Typography role="alert" variant="body2" sx={{ color: 'var(--ff-dash-critical)' }}>
          {getApiErrorMessage(candidates.error)}
        </Typography>
      )}
      {candidates.isSuccess && !candidates.isFetching && list.length === 0 && (
        <Typography role="status" variant="body2" sx={{ color: 'var(--text-muted)' }}>
          {empty}
        </Typography>
      )}
      {!candidates.isFetching && list.length > 0 && (
        <CoinCandidateList
          candidates={list}
          selected={selected}
          onSelect={select}
          locale={locale}
          label={fill(t.chooseCoinFor.value, { ticker })}
          unranked={t.unranked.value}
        />
      )}

      {!(byName || candidates.isFetching) && (
        <Button
          variant="text"
          onClick={() => {
            setByName(true);
            select(null);
          }}
          sx={{ mt: 1.5, color: 'var(--link)' }}
        >
          {t.notInList}
        </Button>
      )}

      {asking && (
        <Typography role="status" variant="body2" sx={{ mt: 2, fontWeight: 500 }}>
          {fill(t.mismatch.value, { symbol: asking.symbol, ticker })}
        </Typography>
      )}
      {refusal && (
        <Typography role="alert" variant="body2" sx={{ mt: 2, color: 'var(--ff-dash-critical)' }}>
          {refusal}
        </Typography>
      )}
    </ModalShell>
  );
}
