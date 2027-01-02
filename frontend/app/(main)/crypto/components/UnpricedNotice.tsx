'use client';

import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import type React from 'react';
import { Fragment } from 'react';
import { useWorkspacePermission } from '@/app/hooks/useWorkspacePermission';
import { useIntlayer } from '@/app/i18n';
import { openCoinCard } from '../hooks/coin-card-store';
import type { CryptoSummary } from '../hooks/useCrypto';

/**
 * Coins left out of the total, said rather than hidden. A ticker no coin is known for gets
 * "Choose coin", for someone who may edit wallets: the person says which coin it is, and it
 * is counted. That includes coins no longer held (`awaitingCoin`), whose rows still wait and
 * keep income or expense unknown. A coin whose price is only late for now waits on its own.
 */
export function UnpricedNotice({
  unpriced,
  awaitingCoin = [],
  onChoose,
}: {
  unpriced: CryptoSummary['unpriced'];
  awaitingCoin?: readonly string[];
  onChoose: (asset: string) => void;
}): React.JSX.Element | null {
  const t = useIntlayer('cryptoPage');
  const picker = useIntlayer('cryptoCoinPicker');
  const card = useIntlayer('cryptoCoinCard');
  const canEdit = useWorkspacePermission('wallet.edit');
  const held = new Set(unpriced.map(item => item.asset));
  const notHeld = awaitingCoin.filter(asset => !held.has(asset));
  if (unpriced.length === 0 && notHeld.length === 0) return null;
  const toChoose = [
    ...new Set([
      ...unpriced.filter(item => item.needsCoin).map(item => item.asset),
      ...awaitingCoin,
    ]),
  ];
  const choosable = canEdit && toChoose.length > 0;

  return (
    <Alert severity="info" variant="outlined">
      <strong>{t.unpriced}</strong>{' '}
      {/* Each ticker opens its coin's card: its places, its transactions, why it has no price. */}
      {[
        ...unpriced.map(item => [item.amount, item.asset] as const),
        ...notHeld.map(asset => [null, asset] as const),
      ].map(([amount, asset], index) => (
        <Fragment key={asset}>
          {index > 0 && ', '}
          {amount && `${amount} `}
          <Link
            component="button"
            type="button"
            underline="always"
            aria-label={card.openCard.value.replace('{{ticker}}', asset)}
            onClick={() => openCoinCard(asset)}
            sx={{ color: 'var(--link)', font: 'inherit', verticalAlign: 'baseline' }}
          >
            {asset}
          </Link>
        </Fragment>
      ))}{' '}
      — {choosable ? picker.unpricedNeedsCoin : t.unpricedHint}
      {choosable && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1 }}>
          {toChoose.map(asset => (
            <Button
              key={asset}
              size="small"
              variant="outlined"
              aria-label={picker.chooseCoinFor.value.replace('{{ticker}}', asset)}
              onClick={() => onChoose(asset)}
            >
              {picker.chooseCoin}: {asset}
            </Button>
          ))}
        </Box>
      )}
    </Alert>
  );
}
