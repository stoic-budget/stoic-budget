import { readTypedMoney } from '@/app/lib/typed-money';
import { currencyOr } from './currency';

export { DEFAULT_RECENT_CURRENCIES } from './currency';
export type StatementExpenseMode = 'scan' | 'manual';
export type ManualStep = 'amount' | 'details';

export const STATEMENTS_OPEN_EXPENSE_DRAWER_EVENT = 'statements:open-expense-drawer';
export const ALWAYS_ALLOW_STATEMENT_DUPLICATES = true;

/**
 * What the scan takes: receipts and invoices (photos, PDF, e-invoice XML) and
 * bank statements (PDF, spreadsheets, bank export formats). The server tells
 * a statement from a receipt.
 */
export const SCAN_FILE_ACCEPT = 'image/*,.pdf,.xml,.csv,.xlsx,.xls,.ofx,.qfx,.qif,.mt940,.sta,.940';

/** A dropped file the scan takes; browsers leave the type of bank exports empty, so the name decides. */
export function isScanFile(file: { name: string; type: string }): boolean {
  if (file.type.startsWith('image/')) {
    return true;
  }
  const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
  return SCAN_FILE_ACCEPT.split(',').includes(extension);
}
export type OpenExpenseDrawerEventDetail = {
  mode?: StatementExpenseMode | string | null;
  /** Asked for by "Upload statement": the drawer speaks of statements. */
  statementUpload?: boolean;
};

/** The same, on a link: `?openExpenseDrawer=scan&statementUpload=1`. */
export const STATEMENT_UPLOAD_PARAM = 'statementUpload';

/**
 * The scan drawer lives on the Documents list, so only that page hears the
 * event. From anywhere else, go there and let `?openExpenseDrawer` open it.
 */
export function openScanUpload(push: (href: string) => void): void {
  if (window.location.pathname.startsWith('/statements/submit')) {
    const detail: OpenExpenseDrawerEventDetail = { mode: 'scan', statementUpload: true };
    window.dispatchEvent(new CustomEvent(STATEMENTS_OPEN_EXPENSE_DRAWER_EVENT, { detail }));
    return;
  }
  push(`/statements/submit?openExpenseDrawer=scan&${STATEMENT_UPLOAD_PARAM}=1`);
}

export type ManualExpenseDraft = {
  amount: string;
  currency: string;
  description: string;
  merchant: string;
  categoryId: string;
  taxRateId: string;
  /** The account the money left; unset keeps the expense off every account. */
  walletId?: string;
  /** Set by a goal's "Add expense": the new row is linked to it. */
  goalId?: string;
};

export type TaxRateOption = {
  id: string;
  name: string;
  rate: number;
  isDefault: boolean;
  isEnabled: boolean;
  /** The days the rate applies, both ends included; a country switch closes the old ones. */
  validFrom?: string;
  validTo?: string | null;
};

/**
 * The enabled rates in force on `day` (YYYY-MM-DD), both ends included, as the server picks them
 * for a row (`backend/src/modules/tax/rates-in-force.ts`).
 */
export const ratesInForceOn = <T extends TaxRateOption>(rates: T[], day: string): T[] =>
  rates.filter(
    rate =>
      rate.isEnabled &&
      (!rate.validFrom || rate.validFrom.slice(0, 10) <= day) &&
      (!rate.validTo || rate.validTo.slice(0, 10) >= day),
  );

export type CreateTaxRatePayload = {
  name: string;
  rate: number;
  isEnabled: true;
};

export type CurrencySearchItem = {
  code: string;
  symbol: string;
  label: string;
  searchText: string;
};

const FALLBACK_WORLD_CURRENCIES = [
  'USD',
  'EUR',
  'JPY',
  'GBP',
  'AUD',
  'CAD',
  'CHF',
  'CNY',
  'SEK',
  'NZD',
  'MXN',
  'SGD',
  'HKD',
  'NOK',
  'KRW',
  'TRY',
  'INR',
  'RUB',
  'BRL',
  'ZAR',
  'AED',
  'SAR',
  'ILS',
  'KZT',
  'UAH',
  'THB',
  'MYR',
  'IDR',
  'PLN',
  'CZK',
] as const;

const getWorldCurrencyCodes = (): string[] => {
  const supportedValuesOf = (
    globalThis.Intl as unknown as {
      supportedValuesOf?: (key: string) => string[];
    }
  ).supportedValuesOf;

  if (typeof supportedValuesOf === 'function') {
    const worldCurrencies = supportedValuesOf('currency');
    if (Array.isArray(worldCurrencies) && worldCurrencies.length > 0) {
      return [...new Set(worldCurrencies.map(code => code.toUpperCase()))];
    }
  }

  return [...FALLBACK_WORLD_CURRENCIES];
};

const getCurrencySymbol = (currencyCode: string): string => {
  try {
    const parts = new Intl.NumberFormat('en', {
      style: 'currency', // not money: only the currency symbol, no amount
      currency: currencyCode,
      currencyDisplay: 'narrowSymbol',
    }).formatToParts(1);

    const symbol = parts.find(part => part.type === 'currency')?.value?.trim();
    return symbol && symbol.length > 0 ? symbol : currencyCode;
  } catch {
    return currencyCode;
  }
};

export const WORLD_CURRENCY_CODES = getWorldCurrencyCodes();

export function buildCurrencySearchIndex(
  codes: string[] = WORLD_CURRENCY_CODES,
): CurrencySearchItem[] {
  return [...new Set(codes.map(code => code.toUpperCase()))]
    .sort((left, right) => left.localeCompare(right))
    .map(code => {
      const symbol = getCurrencySymbol(code);
      const label = `${code} - ${symbol}`;

      return {
        code,
        symbol,
        label,
        searchText: `${code} ${symbol} ${label}`.toLowerCase(),
      };
    });
}

/** Keeps digits and the marks people type; what they mean is read once, by `readTypedMoney`. */
export function sanitizeManualAmountInput(value: string): string {
  return value.replace(/[^\d.,\s]/g, '');
}

export function hasPositiveManualAmount(value: string, currency?: string): boolean {
  return (readTypedMoney(value, currency) ?? 0) > 0;
}

export function computeManualAmountFontSize(value: string): number {
  const BASE_FONT_SIZE = 76;
  const MIN_FONT_SIZE = 24;
  const LAYOUT_WIDTH = 290;
  const SYMBOL_WIDTH_UNITS = 1.2;
  const GAP_WIDTH_UNITS = 0.35;
  const DIGIT_WIDTH_UNITS = 0.62;

  const amountText = value.trim().length > 0 ? value.trim() : '0';
  const widthUnits = SYMBOL_WIDTH_UNITS + GAP_WIDTH_UNITS + amountText.length * DIGIT_WIDTH_UNITS;
  const fittedFontSize = Math.floor(LAYOUT_WIDTH / widthUnits);

  return Math.max(MIN_FONT_SIZE, Math.min(BASE_FONT_SIZE, fittedFontSize));
}

export function resolveExpenseDrawerMode(mode: string | null | undefined): StatementExpenseMode {
  return mode === 'manual' ? 'manual' : 'scan';
}

export function resolveDefaultCurrency(currency: string | null | undefined): string {
  return currencyOr(currency);
}

export function createDefaultManualDraft(currency: string): ManualExpenseDraft {
  return { amount: '', currency, description: '', merchant: '', categoryId: '', taxRateId: '' };
}

export function validateManualExpenseDraft(draft: ManualExpenseDraft): {
  amount: boolean;
  merchant: boolean;
  category: boolean;
} {
  return {
    amount: hasPositiveManualAmount(draft.amount, draft.currency),
    merchant: draft.merchant.trim().length > 0,
    category: draft.categoryId.trim().length > 0,
  };
}
