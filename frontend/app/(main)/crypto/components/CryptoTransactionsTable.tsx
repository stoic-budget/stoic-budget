import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import type React from 'react';
import { ArrowDownRight, ArrowUpRight, ExternalLink, Pencil } from '@/app/components/icons';
import { PRIVATE_CLASS } from '@/app/components/ui/private-amount';
import { RowButton } from '@/app/components/ui/row-button';
import { formatMoney } from '@/app/lib/format-money';
import { formatStoredDateWithOptions } from '@/app/lib/user-format-store';
import { isSupportedAddress } from '../hooks/address-family';
import type { CryptoTransaction } from '../hooks/useCrypto';
import { shortenAddress } from './address';
import { CounterpartyText } from './CounterpartyText';
import { explorerLinks } from './explorer';

export type CryptoTransactionsTableLabels = {
  title: string;
  empty: string;
  date: string;
  wallet: string;
  counterparty: string;
  amount: string;
  worth: string;
  /** In the value column when no price exists for the transfer's day. */
  noPrice: string;
  received: string;
  sent: string;
  /** "Received from {counterparty}". */
  receivedFrom: string;
  /** "Sent to {counterparty}". */
  sentTo: string;
  /** "Open in {explorer}". */
  openInExplorer: string;
  nameAddress: string;
  renameAddress: string;
};

type CryptoTransactionsTableProps = {
  transactions: CryptoTransaction[];
  labels: CryptoTransactionsTableLabels;
  locale: string;
  /** Inside another card: no frame of its own and no title. */
  embedded?: boolean;
  /** Opens the transaction drawer for a row. */
  onOpen?: (transactionId: string) => void;
  /** Asks for a name for the row's counterparty address. */
  onName?: (transaction: CryptoTransaction) => void;
};

const numberCell = { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' } as const;
const DAY_FORMAT: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' };

/** The wallet's name alone: its network would only repeat it ("Tron · Tron"). */
function walletName(transaction: CryptoTransaction): string {
  if (transaction.walletLabel) {
    return transaction.walletLabel;
  }
  return transaction.walletAddress ? shortenAddress(transaction.walletAddress) : '—';
}

function coinAmount(transaction: CryptoTransaction, format: Intl.NumberFormat): string {
  const amount = transaction.cryptoAmount ? format.format(Number(transaction.cryptoAmount)) : '—';
  return transaction.asset ? `${amount} ${transaction.asset}` : amount;
}

export function CryptoTransactionsTable({
  transactions,
  labels,
  locale,
  embedded = false,
  onOpen,
  onName,
}: CryptoTransactionsTableProps): React.JSX.Element {
  const amountFormat = new Intl.NumberFormat(locale, { maximumFractionDigits: 6 });
  const edge = embedded ? 0 : 2;
  // A CSV's rows have no explorer: without links the icon column would be an empty strip.
  const anyLinks = transactions.some(transaction => explorerLinks(transaction) !== null);

  const body =
    transactions.length === 0 ? (
      <Typography
        variant="body2"
        sx={{
          px: edge,
          pb: embedded ? 0 : 3,
          pt: embedded ? 0 : 1,
          color: 'var(--muted-foreground)',
        }}
      >
        {labels.empty}
      </Typography>
    ) : (
      <Box role="group" aria-label={labels.amount} tabIndex={0} sx={{ overflowX: 'auto' }}>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>{labels.date}</TableCell>
              <TableCell>{labels.counterparty}</TableCell>
              <TableCell>{labels.wallet}</TableCell>
              <TableCell align="right">{labels.amount}</TableCell>
              <TableCell align="right">{labels.worth}</TableCell>
              {anyLinks && <TableCell padding="none" />}
            </TableRow>
          </TableHead>
          <TableBody>
            {transactions.map(transaction => {
              const incoming = transaction.direction === 'in';
              const sign = incoming ? '+' : '−';
              const links = explorerLinks(transaction);
              const openLabel = links && labels.openInExplorer.replace('{explorer}', links.name);
              const nameable = Boolean(
                transaction.counterparty && isSupportedAddress(transaction.counterparty),
              );
              const nameLabel = transaction.addressName ? labels.renameAddress : labels.nameAddress;
              return (
                <TableRow
                  key={transaction.id}
                  hover={Boolean(onOpen)}
                  onClick={onOpen ? () => onOpen(transaction.id) : undefined}
                  sx={{
                    '&:last-child td': { borderBottom: 0 },
                    ...(onOpen ? { cursor: 'pointer' } : {}),
                  }}
                >
                  <TableCell sx={{ ...numberCell, color: 'var(--muted-foreground)' }}>
                    {onOpen ? (
                      // The keyboard's way in; its click reaches the row's.
                      <RowButton>
                        {formatStoredDateWithOptions(transaction.date, DAY_FORMAT, locale)}
                      </RowButton>
                    ) : (
                      formatStoredDateWithOptions(transaction.date, DAY_FORMAT, locale)
                    )}
                  </TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      <Box
                        component="span"
                        sx={{ display: 'inline-flex', color: 'var(--muted-foreground)' }}
                      >
                        {incoming ? <ArrowDownRight size={16} /> : <ArrowUpRight size={16} />}
                      </Box>
                      <CounterpartyText transaction={transaction} links={links} labels={labels} />
                      {onName && nameable && (
                        <IconButton
                          size="small"
                          aria-label={nameLabel}
                          title={nameLabel}
                          onClick={event => {
                            event.stopPropagation();
                            onName(transaction);
                          }}
                          sx={{ color: 'var(--muted-foreground)', p: 0.5 }}
                        >
                          <Pencil size={14} />
                        </IconButton>
                      )}
                    </Box>
                  </TableCell>
                  <TableCell sx={{ color: 'var(--muted-foreground)', whiteSpace: 'nowrap' }}>
                    {walletName(transaction)}
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{
                      ...numberCell,
                      fontWeight: 500,
                      color: incoming ? 'var(--money-up)' : 'var(--foreground)',
                    }}
                  >
                    {sign}
                    {coinAmount(transaction, amountFormat)}
                  </TableCell>
                  <TableCell
                    align="right"
                    className={PRIVATE_CLASS}
                    sx={{ ...numberCell, fontWeight: 400, color: 'var(--foreground)' }}
                  >
                    {transaction.amount === null
                      ? labels.noPrice
                      : formatMoney(transaction.amount, transaction.currency, locale)}
                  </TableCell>
                  {anyLinks && (
                    <TableCell padding="none" align="right" sx={{ width: 32 }}>
                      {links && openLabel && (
                        <Box
                          component="a"
                          href={links.transaction}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={openLabel}
                          title={openLabel}
                          onClick={event => event.stopPropagation()}
                          sx={{
                            display: 'inline-flex',
                            py: 0.75,
                            pl: 1.5,
                            borderRadius: 1,
                            color: 'var(--muted-foreground)',
                            '&:hover': { color: 'var(--foreground)' },
                            '&:active': { opacity: 0.6 },
                          }}
                        >
                          <ExternalLink size={16} />
                        </Box>
                      )}
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Box>
    );

  if (embedded) {
    return body;
  }

  return (
    <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
      <Typography
        variant="subtitle1"
        sx={{
          fontWeight: 500,
          px: 2,
          pt: 2,
          pb: 1,
        }}
      >
        {labels.title}
      </Typography>
      {body}
    </Paper>
  );
}
