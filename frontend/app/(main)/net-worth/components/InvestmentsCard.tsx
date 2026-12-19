'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { MissingRatesBanner } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import { Pencil, Plus, Trash2 } from '@/app/components/icons';
import { ImportFromFileButton } from '@/app/components/import-wizard/ImportFromFileButton';
import { PRIVATE_CLASS, PrivateAmount } from '@/app/components/ui/private-amount';
import { useConfirmDelete } from '@/app/components/useConfirmDelete';
import { useIntlayer } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import { useInvestments } from '../hooks/useInvestments';
import { AccountGain } from './AccountGain';
import { AddAccountDialog } from './AddAccountDialog';
import { AddHoldingRow } from './AddHoldingRow';
import { ASSET_CLASS_KEYS } from './asset-class-keys';
import { EditHoldingDialog } from './EditHoldingDialog';
import { HoldingPriceCells } from './HoldingPriceCells';
import { HoldingTradesDrawer } from './HoldingTradesDrawer';
import { CardTitle, cardSx } from './net-worth-ui';

export { ASSET_CLASS_KEYS };

interface InvestmentsCardProps {
  currency: string;
  locale: string;
}

/** Investment and retirement accounts with their holdings, right under the net worth they feed. */
export function InvestmentsCard({ currency, locale }: InvestmentsCardProps) {
  const t = useIntlayer('netWorthPage');
  const trades = useIntlayer('investmentTrades');
  const {
    accounts,
    saving,
    createAccount,
    deleteAccount,
    addHolding,
    updateHolding,
    deleteHolding,
    refreshPrices,
    reload,
  } = useInvestments();
  const [adding, setAdding] = useState(false);
  const [tradesOf, setTradesOf] = useState<string | null>(null);
  const holdings = accounts.flatMap(account => account.holdings);
  const opened = holdings.find(item => item.id === tradesOf);
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = holdings.find(item => item.id === editingId);
  // An account goes with its holdings, a holding with its trades: asked first (#1374).
  const confirmDelete = useConfirmDelete([...accounts, ...holdings], id =>
    accounts.some(account => account.id === id) ? deleteAccount(id) : deleteHolding(id),
  );
  const money = (value: number) => formatMoney(value, currency, locale);
  // Behind the dashes: what was moved on a day with no rate, and what is priced in such a currency.
  const missingFlows = accounts.flatMap(account => account.missing);
  const unratedPrices = accounts
    .flatMap(account => account.holdings)
    .filter(holding => holding.noRate)
    .map(holding => holding.priceCurrency);
  const hasSymbols = accounts.some(account => account.holdings.some(holding => holding.symbol));

  return (
    <Box sx={cardSx}>
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: 2,
          flexWrap: 'wrap',
        }}
      >
        <Box>
          <CardTitle>{t.investmentsTitle}</CardTitle>
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
              mt: 0.5,
            }}
          >
            {t.investmentsHint}
          </Typography>
        </Box>
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
          {accounts.length > 0 && (
            <ImportFromFileButton
              target="trades"
              onImported={() => void reload()}
              renderTrigger={open => (
                <Button size="small" variant="text" onClick={open}>
                  {trades.importTrades}
                </Button>
              )}
            />
          )}
          {hasSymbols && (
            <Button
              size="small"
              variant="outlined"
              disabled={saving}
              onClick={() => refreshPrices()}
            >
              {t.refreshPrices}
            </Button>
          )}
          {accounts.length > 0 && (
            <Button size="small" variant="text" onClick={() => setAdding(true)}>
              <Plus size={16} aria-hidden />
              {t.addAccount}
            </Button>
          )}
        </Box>
      </Box>

      <MissingRatesBanner notCounted={unratedPrices} missing={missingFlows} />

      {/* Nothing yet: one quiet line and a way to add, no form on the page. */}
      {accounts.length === 0 && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mt: 2 }}>
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
            }}
          >
            {t.noAccounts}
          </Typography>
          <Button size="small" variant="text" onClick={() => setAdding(true)}>
            <Plus size={16} aria-hidden />
            {t.addAccount}
          </Button>
        </Box>
      )}

      {accounts.map(account => (
        <Box key={account.id} sx={{ mt: 3 }} data-testid={`investment-account-${account.id}`}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <Typography
              variant="subtitle1"
              sx={{
                fontWeight: 500,
                flex: 1,
              }}
            >
              {account.name}
              <Typography
                component="span"
                variant="caption"
                sx={{
                  color: 'text.secondary',
                  ml: 1,
                }}
              >
                {account.kind === 'retirement' ? t.kindRetirement : t.kindInvestment}
              </Typography>
            </Typography>
            <Typography variant="body2">
              {t.value}:{' '}
              <strong className={PRIVATE_CLASS}>
                {account.value === null ? '—' : money(account.value)}
              </strong>
            </Typography>
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
              }}
            >
              {t.contributed}:{' '}
              <PrivateAmount>
                {account.contributed === null ? '—' : money(account.contributed)}
              </PrivateAmount>
            </Typography>
            <AccountGain gain={account.gain} money={money} />
            <IconButton
              size="small"
              aria-label={`${t.delete.value} ${account.name}`}
              disabled={saving}
              onClick={() => confirmDelete.ask(account.id)}
            >
              <Trash2 size={16} />
            </IconButton>
          </Box>

          {account.holdings.length > 0 && (
            <Box
              component="table"
              sx={{
                width: '100%',
                borderCollapse: 'collapse',
                mt: 1,
                '& th': { textAlign: 'left', py: 0.5, color: 'text.secondary', fontSize: 12 },
                '& td': { py: 0.75, borderTop: 1, borderColor: 'divider', fontSize: 14 },
              }}
            >
              <thead>
                <tr>
                  <th>{t.holdingName}</th>
                  <th>{t.assetClass}</th>
                  <th>{t.quantity}</th>
                  <th>{t.price}</th>
                  <th>{t.value}</th>
                  <th aria-label={t.delete.value} />
                </tr>
              </thead>
              <tbody>
                {account.holdings.map(holding => (
                  <tr key={holding.id}>
                    <td>
                      <Button
                        variant="text"
                        size="small"
                        onClick={() => setTradesOf(holding.id)}
                        sx={{
                          p: 0,
                          minWidth: 0,
                          color: 'text.primary',
                          font: 'inherit',
                          textAlign: 'left',
                          textTransform: 'none',
                          // Inline, so a long name wraps like the text it replaced.
                          display: 'inline',
                          whiteSpace: 'normal',
                          verticalAlign: 'baseline',
                          '&:hover': { color: 'var(--link)', background: 'none' },
                        }}
                      >
                        {holding.name}
                      </Button>
                      {holding.symbol && (
                        <Typography
                          component="span"
                          variant="caption"
                          sx={{
                            color: 'text.secondary',
                          }}
                        >
                          {' '}
                          {holding.symbol}
                        </Typography>
                      )}
                    </td>
                    <td>{t[ASSET_CLASS_KEYS[holding.assetClass] as 'classStock']}</td>
                    <td>
                      {holding.quantity}
                      {holding.hasTrades && (
                        <Typography
                          variant="caption"
                          sx={{ display: 'block', color: 'text.secondary' }}
                        >
                          {trades.fromTrades}
                        </Typography>
                      )}
                    </td>
                    <HoldingPriceCells holding={holding} locale={locale} money={money} />
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <IconButton
                        size="small"
                        aria-label={`${trades.edit.value} ${holding.name}`}
                        onClick={() => setEditingId(holding.id)}
                      >
                        <Pencil size={14} />
                      </IconButton>
                      <IconButton
                        size="small"
                        aria-label={`${t.delete.value} ${holding.name}`}
                        disabled={saving}
                        onClick={() => confirmDelete.ask(holding.id)}
                      >
                        <Trash2 size={14} />
                      </IconButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Box>
          )}

          <AddHoldingRow
            account={account}
            saving={saving}
            onAdd={input => addHolding(account.id, input)}
          />
        </Box>
      ))}

      {opened && (
        <HoldingTradesDrawer holding={opened} locale={locale} onClose={() => setTradesOf(null)} />
      )}
      {confirmDelete.dialog}
      {editing && (
        <EditHoldingDialog
          key={editing.id}
          holding={editing}
          saving={saving}
          onClose={() => setEditingId(null)}
          onSave={input => updateHolding(editing.id, input)}
        />
      )}
      <AddAccountDialog
        open={adding}
        saving={saving}
        onClose={() => setAdding(false)}
        onCreate={createAccount}
      />
    </Box>
  );
}
