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

/** Hex and bech32 read the same in any case; base58 (Tron, Solana, legacy Bitcoin) does not. */
const CASE_INSENSITIVE = /^(0x[0-9a-f]{40}|(bc|tb)1[0-9a-z]+)$/i;

export type CryptoPayeeKeyInput = {
  cryptoWalletId?: string | null;
  /** The counterparty's full address, as the sync wrote it. */
  counterpartyAccount?: string | null;
  /** The network's name, as the sync wrote it. */
  counterpartyBank?: string | null;
};

/** The key of a synced transfer with a counterparty address, else null. */
export function cryptoPayeeKey({
  cryptoWalletId,
  counterpartyAccount,
  counterpartyBank,
}: CryptoPayeeKeyInput): string | null {
  const address = counterpartyAccount?.trim();
  const network = counterpartyBank?.trim().toLowerCase();
  if (!(cryptoWalletId && address && network)) {
    return null;
  }
  const normalized = CASE_INSENSITIVE.test(address) ? address.toLowerCase() : address;
  return `${PREFIX}${network}:${normalized}`;
}

export const isCryptoPayeeKey = (key: string | null | undefined): boolean =>
  Boolean(key?.startsWith(PREFIX));
