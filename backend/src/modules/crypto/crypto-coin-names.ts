/**
 * CoinGecko's names for the built-in coins, as CoinGecko listed them on 2026-12-24. Kept here
 * because four of them (WBTC, WETH, MKR, MATIC) are outside the top 250 the other names come
 * from, and a built-in coin is never matched by ticker: its name cannot be the wrong coin's.
 */
export const BUILT_IN_COIN_NAMES: Readonly<Record<string, string>> = {
  ETH: 'Ethereum',
  WETH: 'WETH',
  USDT: 'Tether',
  USDC: 'USDC',
  DAI: 'Dai',
  WBTC: 'Wrapped Bitcoin',
  LINK: 'Chainlink',
  UNI: 'Uniswap',
  AAVE: 'Aave',
  MATIC: 'MATIC (migrated to POL)',
  ARB: 'Arbitrum',
  OP: 'Optimism',
  TRX: 'TRON',
  POL: 'POL (ex-MATIC)',
  BTC: 'Bitcoin',
  SOL: 'Solana',
  LDO: 'Lido DAO',
  SHIB: 'Shiba Inu',
  PEPE: 'Pepe',
  CRV: 'Curve DAO',
  MKR: 'Maker',
  ENS: 'Ethereum Name Service',
};
