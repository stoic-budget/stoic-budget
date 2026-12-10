import type { BalanceAccountNode } from '@/app/lib/contracts';
import { storedDecimal } from '@/app/lib/contracts/money/minor';

/** The balance sheet's pure helpers: dates for the picker, the tree's defaults, the export's file name. */

export const toDateInputValue = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const collectEditableValues = (
  accounts: BalanceAccountNode[],
  result: Record<string, string>,
  currency: string,
): void => {
  for (const account of accounts) {
    if (account.isEditable) {
      // With no rate the line has no amount here: the field shows what was typed, as typed.
      result[account.id] = account.entered
        ? storedDecimal(account.entered.amount, account.entered.currency)
        : storedDecimal(account.amount ?? 0, currency);
    }
    if (account.children.length > 0) {
      collectEditableValues(account.children, result, currency);
    }
  }
};

export const collectExpandableDefaults = (
  accounts: BalanceAccountNode[],
  result: Record<string, boolean>,
): void => {
  for (const account of accounts) {
    // A group with nothing in it starts collapsed; the user's own choice wins on refresh.
    if (account.isExpandable || account.children.length > 0) {
      result[account.id] = account.amount !== 0;
    }
    if (account.children.length > 0) {
      collectExpandableDefaults(account.children, result);
    }
  }
};

export const parseContentDispositionFileName = (contentDisposition?: string): string | null => {
  if (!contentDisposition) return null;

  const utfMatch = /filename\*=UTF-8''([^;]+)/i.exec(contentDisposition);
  if (utfMatch?.[1]) {
    return decodeURIComponent(utfMatch[1]);
  }

  const asciiMatch = /filename="?([^";]+)"?/i.exec(contentDisposition);
  if (asciiMatch?.[1]) {
    return asciiMatch[1];
  }

  return null;
};

/** The input values of both sides of a sheet, each in the digits its amount is stored in. */
export const editableValuesOf = (sheet: {
  assets: { sections: BalanceAccountNode[] };
  liabilities: { sections: BalanceAccountNode[] };
  currency: string;
}): Record<string, string> => {
  const values: Record<string, string> = {};
  collectEditableValues(sheet.assets.sections, values, sheet.currency);
  collectEditableValues(sheet.liabilities.sections, values, sheet.currency);
  return values;
};
