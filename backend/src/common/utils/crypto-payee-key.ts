/**
 * The payee key of a crypto transfer: its network and the counterparty's whole
 * address, never the shortened `0xabcd…1234` the row shows. Address poisoning
 * sends dust from an address with the same first and last characters as one the
 * user pays, hoping they copy it; keying on anything less than the whole
 * address would give that look-alike the real one's name and category.
 *
 * The prefix holds a `:`, which `payeeKeyOf` never emits, so no bank descriptor
 * can produce or prefix-match one of these keys.
 */
const PREFIX = 'crypto:';

/**
 * Hex (EVM) and Bitcoin's bech32 read the same in any case; base58 (Tron,
 * Solana, legacy Bitcoin) does not. Bech32 is told by the network, since a
 * base58 address may start with "bc1" too. Base58 has no 0, so no Tron or
 * Solana address looks like hex.
 */
const caseInsensitive = (network: string, address: string): boolean =>
  /^0x[0-9a-f]{40}$/i.test(address) || (network === 'bitcoin' && /^(bc|tb)1/i.test(address));

export type CryptoPayeeKeyInput = {
  cryptoWalletId?: string | null;
  /** The counterparty's full address, as the sync wrote it. */
  counterpartyAccount?: string | null;
  /** The network's name, as the sync wrote it. */
  counterpartyBank?: string | null;
  /** The key the row already has: a split part keeps its transfer's address key. */
  payeeKey?: string | null;
};

/**
 * The key of a synced transfer with a counterparty address, else null. A row
 * with no wallet of its own that already holds an address key (a split part)
 * keeps it, so it never falls back to the shortened form.
 */
export function cryptoPayeeKey({
  cryptoWalletId,
  counterpartyAccount,
  counterpartyBank,
  payeeKey,
}: CryptoPayeeKeyInput): string | null {
  const address = counterpartyAccount?.trim();
  const network = counterpartyBank?.trim().toLowerCase();
  if (!(cryptoWalletId && address && network)) {
    return !cryptoWalletId && isCryptoPayeeKey(payeeKey) ? (payeeKey as string) : null;
  }
  const normalized = caseInsensitive(network, address) ? address.toLowerCase() : address;
  return `${PREFIX}${network}:${normalized}`;
}

export const isCryptoPayeeKey = (key: string | null | undefined): boolean =>
  Boolean(key?.startsWith(PREFIX));
