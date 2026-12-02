import type { ChainFamily } from '@/app/lib/contracts';

const EVM_ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;
const TRON_ADDRESS_PATTERN = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
const BITCOIN_BECH32_PATTERN = /^(bc1[02-9ac-hj-np-z]{11,71}|BC1[02-9AC-HJ-NP-Z]{11,71})$/;
const BITCOIN_BASE58_PATTERN = /^[13][1-9A-HJ-NP-Za-km-z]{25,33}$/;
const SOLANA_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
/** A whole Bitcoin wallet rather than one of its addresses. */
const EXTENDED_KEY_PATTERN = /^[xyz]pub[1-9A-HJ-NP-Za-km-z]{95,115}$/;

/**
 * The network family an address looks like, for the connect form. It goes by shape
 * only; the server has the final word (it checks Bitcoin and Tron checksums and
 * the length of a Solana key), so a rare look-alike is rejected there, not booked.
 */
export function addressFamily(address: string): ChainFamily | null {
  if (EVM_ADDRESS_PATTERN.test(address)) {
    return 'evm';
  }
  if (TRON_ADDRESS_PATTERN.test(address)) {
    return 'tron';
  }
  if (
    BITCOIN_BECH32_PATTERN.test(address) ||
    BITCOIN_BASE58_PATTERN.test(address) ||
    EXTENDED_KEY_PATTERN.test(address)
  ) {
    return 'bitcoin';
  }
  if (SOLANA_PATTERN.test(address)) {
    return 'solana';
  }
  return null;
}

export function isSupportedAddress(address: string): boolean {
  return addressFamily(address) !== null;
}
