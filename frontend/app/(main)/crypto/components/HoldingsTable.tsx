import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import type React from 'react';
import { formatDayLabel } from '@/app/components/charts/chart-format';
import { Plus } from '@/app/components/icons';
import { PRIVATE_CLASS, PrivateAmount } from '@/app/components/ui/private-amount';
import { RowButton } from '@/app/components/ui/row-button';
import { useIntlayer } from '@/app/i18n';
import { openCoinCard } from '../hooks/coin-card-store';
import type { CryptoHolding } from '../hooks/useCrypto';
import { formatCoinPrice } from './coin-price';
import { TokenIcon } from './TokenIcon';

type HoldingsTableLabels = {
  title: string;
  /** In place of the table; it must not say there are no coins, which may be untrue. */
  empty: string;
  asset: string;
  balance: string;
  price: string;
  worth: string;
  avgCost: string;
  unrealized: string;
  basisUnknown: string;
  share: string;
  addHolding: string;
};

type HoldingsTableProps = {
  holdings: CryptoHolding[];
  labels: HoldingsTableLabels;
  locale: string;
  currency: string;
  money: (value: number) => string;
  /** Opens the hand-kept holdings; a ghost button in the header, not a card of its own. */
  onAddHolding: () => void;
};

/** A gain or loss under this share of the cost is noise and stays uncoloured. */
const SIGNAL_PERCENT = 0.5;

const numberCell = { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' } as const;

/**
 * Profit not taken yet, against what the coins cost. An asset with no purchase on
 * record shows nothing rather than a gain measured from zero.
 */
export function GainCell({
  holding,
  money,
}: {
  holding: CryptoHolding;
  money: (value: number) => string;
}): React.JSX.Element {
  if (holding.unrealized === null) {
    return <span>—</span>;
  }
  const percent = holding.unrealizedPercent;
  const color =
    percent === null || Math.abs(percent) < SIGNAL_PERCENT
      ? 'text.primary'
      : percent > 0
        ? 'var(--money-up)'
        : 'var(--money-down)';
  return (
    <Typography
      component="span"
      variant="inherit"
      className={PRIVATE_CLASS}
      sx={{ color, fontVariantNumeric: 'tabular-nums' }}
    >
      {holding.unrealized > 0 ? '+' : ''}
      {money(holding.unrealized)}
      {percent === null ? null : (
        <Box component="span" sx={{ ml: 0.75, fontSize: '0.9em', color: 'var(--text-muted)' }}>
          {percent > 0 ? '+' : ''}
          {percent}%
        </Box>
      )}
    </Typography>
  );
}

/** Its slice of the portfolio, as a figure and a thin bar. */
function ShareCell({ share }: { share: number }): React.JSX.Element {
  return (
    <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>
      <Box
        aria-hidden
        sx={{
          width: 64,
          height: 4,
          borderRadius: 2,
          bgcolor: 'var(--icon-badge-bg)',
          overflow: 'hidden',
        }}
      >
        <Box
          sx={{ width: `${Math.min(share, 100)}%`, height: '100%', bgcolor: 'var(--primary)' }}
        />
      </Box>
      <Box component="span" className={PRIVATE_CLASS} sx={{ minWidth: 36, textAlign: 'right' }}>
        {share < 1 ? '<1%' : `${Math.round(share)}%`}
      </Box>
    </Box>
  );
}

export function HoldingsTable({
  holdings,
  labels,
  locale,
  currency,
  money,
  onAddHolding,
}: HoldingsTableProps): React.JSX.Element {
  // "Price from {{date}}": a stand-in price when CoinGecko gave none today (#696).
  const priceFrom = useIntlayer('cryptoPage').priceFrom.value;
  const openCard = useIntlayer('cryptoCoinCard').openCard.value;
  // On-chain amounts carry up to 18 decimals; six is enough to read a balance.
  const amountFormat = new Intl.NumberFormat(locale, { maximumFractionDigits: 6 });
  // A holding with no value leaves the whole unknown: shares of the rest would not be shares.
  const total = holdings.some(holding => holding.value === null)
    ? null
    : holdings.reduce((sum, holding) => sum + (holding.value ?? 0), 0);
  const unitPrice = (asset: string, value: number | null) =>
    formatCoinPrice(asset, value, currency, locale, money);

  return (
    <Paper variant="outlined" sx={{ overflow: 'hidden', pb: 3 }}>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          px: 3,
          pt: 3,
          pb: 1.5,
        }}
      >
        <Typography
          variant="subtitle1"
          sx={{
            fontWeight: 500,
          }}
        >
          {labels.title}
        </Typography>
        <Button size="small" variant="text" onClick={onAddHolding}>
          <Plus size={16} aria-hidden />
          {labels.addHolding}
        </Button>
      </Box>
      {holdings.length === 0 ? (
        <Typography variant="body2" sx={{ px: 3, color: 'var(--text-muted)' }}>
          {labels.empty}
        </Typography>
      ) : (
        <Box role="group" aria-label={labels.asset} tabIndex={0} sx={{ overflowX: 'auto' }}>
          <Table
            size="small"
            sx={{
              '& td, & th': { px: { xs: 3, md: 1 } },
              '& td:first-of-type, & th:first-of-type': { pl: 3 },
              '& td:last-of-type, & th:last-of-type': { pr: 3 },
              // A step above the app's 14px, as in the activity card below.
              '& tbody .MuiTableCell-root': { fontSize: { md: 15 } },
              '& thead .MuiTableCell-root': { fontSize: { md: 14 } },
            }}
          >
            <TableHead>
              <TableRow>
                <TableCell>{labels.asset}</TableCell>
                <TableCell align="right">{labels.balance}</TableCell>
                <TableCell align="right">{labels.price}</TableCell>
                <TableCell align="right">{labels.avgCost}</TableCell>
                <TableCell align="right">{labels.unrealized}</TableCell>
                <TableCell align="right">{labels.share}</TableCell>
                <TableCell align="right">{labels.worth}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {holdings.map(holding => (
                <TableRow
                  key={holding.asset}
                  hover
                  // A button or link of its own inside the row does its own thing, not the card.
                  onClick={event => {
                    const target = event.target as HTMLElement;
                    if (!target.closest('a, button:not(.seneca-row-button)')) {
                      openCoinCard(holding.asset);
                    }
                  }}
                  sx={{ cursor: 'pointer', '&:last-child td': { borderBottom: 0 } }}
                >
                  <TableCell>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
                      <TokenIcon asset={holding.asset} coinId={holding.coinId} />
                      {/* The keyboard's way in; its click reaches the row's. */}
                      <Typography
                        component={RowButton}
                        variant="inherit"
                        aria-label={openCard.replace('{{ticker}}', holding.asset)}
                        sx={{
                          fontWeight: 500,
                        }}
                      >
                        {holding.asset}
                      </Typography>
                    </Box>
                  </TableCell>
                  <TableCell align="right" sx={numberCell}>
                    {amountFormat.format(Number(holding.amount))}
                  </TableCell>
                  <TableCell align="right" sx={{ ...numberCell, color: 'text.secondary' }}>
                    {unitPrice(holding.asset, holding.price)}
                    {/* An old price must not read as today's (#696). */}
                    {holding.priceAsOf && (
                      <Typography
                        variant="caption"
                        sx={{ display: 'block', color: 'text.secondary' }}
                        data-testid="crypto-price-from"
                      >
                        {priceFrom.replace('{{date}}', formatDayLabel(holding.priceAsOf, locale))}
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell align="right" sx={{ ...numberCell, color: 'text.secondary' }}>
                    {holding.avgCost === null ? (
                      <Typography
                        component="span"
                        variant="inherit"
                        sx={{
                          color: 'text.disabled',
                        }}
                      >
                        {labels.basisUnknown}
                      </Typography>
                    ) : (
                      <PrivateAmount>{unitPrice(holding.asset, holding.avgCost)}</PrivateAmount>
                    )}
                  </TableCell>
                  <TableCell align="right" sx={numberCell}>
                    <GainCell holding={holding} money={money} />
                  </TableCell>
                  <TableCell align="right" sx={{ ...numberCell, color: 'text.secondary' }}>
                    {holding.value === null || total === null ? (
                      '—'
                    ) : (
                      <ShareCell share={total > 0 ? (holding.value / total) * 100 : 0} />
                    )}
                  </TableCell>
                  <TableCell
                    align="right"
                    className={PRIVATE_CLASS}
                    sx={{ ...numberCell, fontWeight: 500 }}
                  >
                    {holding.value === null ? '—' : money(holding.value)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
      )}
    </Paper>
  );
}
