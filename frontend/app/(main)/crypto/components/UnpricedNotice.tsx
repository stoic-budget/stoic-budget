'use client';

import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import type React from 'react';
import { useWorkspacePermission } from '@/app/hooks/useWorkspacePermission';
import { useIntlayer } from '@/app/i18n';
import type { CryptoSummary } from '../hooks/useCrypto';

/**
 * Coins held but left out of the total, said rather than hidden. A ticker no coin is known
 * for gets "Choose coin", for someone who may edit wallets: the person says which coin it is,
 * and it is counted. A coin whose price is only late for now waits on its own.
 */
export function UnpricedNotice({
  unpriced,
  onChoose,
}: {
  unpriced: CryptoSummary['unpriced'];
  onChoose: (asset: string) => void;
}): React.JSX.Element | null {
  const t = useIntlayer('cryptoPage');
  const picker = useIntlayer('cryptoCoinPicker');
  const canEdit = useWorkspacePermission('wallet.edit');
  if (unpriced.length === 0) return null;
  const choosable = canEdit && unpriced.some(item => item.needsCoin);

  return (
    <Alert severity="info" variant="outlined">
      <strong>{t.unpriced}</strong>{' '}
      {unpriced.map(item => `${item.amount} ${item.asset}`).join(', ')} —{' '}
      {choosable ? picker.unpricedNeedsCoin : t.unpricedHint}
      {choosable && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1 }}>
          {unpriced
            .filter(item => item.needsCoin)
            .map(item => (
              <Button
                key={item.asset}
                size="small"
                variant="outlined"
                aria-label={picker.chooseCoinFor.value.replace('{{ticker}}', item.asset)}
                onClick={() => onChoose(item.asset)}
              >
                {picker.chooseCoin}: {item.asset}
              </Button>
            ))}
        </Box>
      )}
    </Alert>
  );
}
