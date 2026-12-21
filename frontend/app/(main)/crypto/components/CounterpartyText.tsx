import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import type React from 'react';
import { isSupportedAddress } from '../hooks/address-family';
import type { CryptoTransaction } from '../hooks/useCrypto';
import { shortenAddress } from './address';
import type { ExplorerLinks } from './explorer';

type CounterpartyTextProps = {
  transaction: CryptoTransaction;
  links: ExplorerLinks | null;
  labels: {
    received: string;
    sent: string;
    receivedFrom: string;
    sentTo: string;
    openInExplorer: string;
  };
};

/**
 * "Sent to TLz1…Kw33" (or to the name the address was given) on one line, the
 * address leading to its page on the explorer.
 */
export function CounterpartyText({
  transaction,
  links,
  labels,
}: CounterpartyTextProps): React.JSX.Element {
  const incoming = transaction.direction === 'in';
  const { counterparty } = transaction;
  if (!counterparty) {
    return (
      <Typography variant="inherit" component="span">
        {incoming ? labels.received : labels.sent}
      </Typography>
    );
  }
  // A named address reads by its name; the full address stays in the tooltip and the link.
  const party =
    transaction.addressName ??
    (isSupportedAddress(counterparty) ? shortenAddress(counterparty) : counterparty);
  const sentence = incoming ? labels.receivedFrom : labels.sentTo;
  if (!links?.counterparty) {
    return (
      <Typography variant="inherit" component="span" title={counterparty}>
        {sentence.replace('{counterparty}', party)}
      </Typography>
    );
  }
  const [before, after] = sentence.split('{counterparty}');
  return (
    <Typography variant="inherit" component="span">
      {before}
      <Box
        component="a"
        href={links.counterparty}
        target="_blank"
        rel="noopener noreferrer"
        title={`${counterparty}\n${labels.openInExplorer.replace('{explorer}', links.name)}`}
        // The row opens the transaction; the address opens the explorer, and only that.
        onClick={event => event.stopPropagation()}
        sx={{
          color: 'inherit',
          textDecoration: 'underline',
          textDecorationColor: 'var(--muted-foreground)',
          textUnderlineOffset: '3px',
          '&:hover': { textDecorationColor: 'currentColor' },
          '&:active': { opacity: 0.6 },
        }}
      >
        {party}
      </Box>
      {after}
    </Typography>
  );
}
