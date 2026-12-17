import { cryptoPayeeKey, isCryptoPayeeKey } from '@/common/utils/crypto-payee-key';
import { payeeKeyOf } from '@/common/utils/payee-key.util';

/** Invented addresses. The look-alike shares the first six and last four characters. */
const REAL = '0xabcdef1111111111111111111111111111aa1234';
const LOOK_ALIKE = '0xabcdef2222222222222222222222222222bb1234';
const TRON = 'TExampLeTronAddrMemberOneAbCdEf123';

const transfer = (counterpartyAccount: string | null, network = 'Ethereum') => ({
  cryptoWalletId: 'wallet-1',
  counterpartyAccount,
  counterpartyBank: network,
  counterpartyName: counterpartyAccount
    ? `${counterpartyAccount.slice(0, 6)}…${counterpartyAccount.slice(-4)}`
    : 'Kraken',
  paymentPurpose: 'Sent 0.5 ETH',
});

describe('cryptoPayeeKey', () => {
  it('keys a transfer by its network and whole address', () => {
    expect(payeeKeyOf(transfer(REAL))).toBe(`crypto:ethereum:${REAL}`);
  });

  it('gives a look-alike address with the same ends a key of its own', () => {
    expect(transfer(REAL).counterpartyName).toBe(transfer(LOOK_ALIKE).counterpartyName);
    expect(payeeKeyOf(transfer(LOOK_ALIKE))).not.toBe(payeeKeyOf(transfer(REAL)));
  });

  it('reads an EVM address in any case as one, and keeps the case of base58', () => {
    expect(payeeKeyOf(transfer(REAL.toUpperCase().replace('0X', '0x')))).toBe(
      payeeKeyOf(transfer(REAL)),
    );
    expect(payeeKeyOf(transfer(TRON, 'Tron'))).toBe(`crypto:tron:${TRON}`);
    expect(payeeKeyOf(transfer(TRON.toLowerCase(), 'Tron'))).not.toBe(`crypto:tron:${TRON}`);
  });

  it('reads bech32 in any case on Bitcoin only', () => {
    const bech32 = 'bc1qexampleaddressmemberone0000000000000';
    expect(payeeKeyOf(transfer(bech32.toUpperCase(), 'Bitcoin'))).toBe(`crypto:bitcoin:${bech32}`);
    // A base58 address of another network that happens to start the same keeps its case.
    expect(payeeKeyOf(transfer('Bc1KqWnD8xExampleSolanaMemberOne', 'Solana'))).toBe(
      'crypto:solana:Bc1KqWnD8xExampleSolanaMemberOne',
    );
  });

  it('keeps one address on two networks apart', () => {
    expect(payeeKeyOf(transfer(REAL, 'Polygon'))).not.toBe(payeeKeyOf(transfer(REAL)));
  });

  it('leaves an exchange import and a bank row to the descriptor', () => {
    expect(cryptoPayeeKey(transfer(null))).toBeNull();
    expect(payeeKeyOf(transfer(null))).toBe('kraken');
    const bankRow = { counterpartyName: 'ACME Store', counterpartyAccount: 'DE00123', counterpartyBank: 'Bank' };
    expect(payeeKeyOf(bankRow)).toBe('acme store');
  });

  it('cannot be produced by a descriptor', () => {
    expect(isCryptoPayeeKey(payeeKeyOf({ counterpartyName: `crypto:ethereum:${REAL}` }))).toBe(false);
  });
});
