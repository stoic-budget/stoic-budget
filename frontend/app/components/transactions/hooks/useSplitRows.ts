'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { readFormAmount } from '@/app/components/ui/amount-text-field';
import { checkSplit, distributeEvenAmounts } from '@/app/lib/contracts/money/split';
import { minorUnitsOf } from '@/app/lib/currency';
import type { SplitPartInput } from './useTransactionSplit';

export const MAX_SPLIT_PARTS = 20;
export const MIN_SPLIT_PARTS = 2;

export interface SplitPartRow {
  amount: string;
  categoryId: string;
}

export interface UseSplitRowsResult {
  rows: SplitPartRow[];
  /** The currency's minor units: 2 for cents, 3 for KWD fils, 0 for yen (#1139). */
  digits: number;
  remaining: number;
  balanced: boolean;
  canSave: boolean;
  updateRow: (index: number, field: keyof SplitPartRow, value: string) => void;
  addRow: () => void;
  removeRow: (index: number) => void;
  distributeEvenly: () => void;
  buildParts: () => SplitPartInput[];
}

const emptyRow = (): SplitPartRow => ({ amount: '', categoryId: '' });
const emptyRows = (): SplitPartRow[] => [emptyRow(), emptyRow()];

export { distributeEvenAmounts };

export function useSplitRows(
  open: boolean,
  totalAmount: number,
  currency?: string,
): UseSplitRowsResult {
  const digits = minorUnitsOf(currency);
  const [rows, setRows] = useState<SplitPartRow[]>(emptyRows);

  useEffect(() => {
    if (open) {
      setRows(emptyRows());
    }
  }, [open]);

  // Unreadable text counts as 0, so the split cannot be saved until it reads.
  const amounts = useMemo(
    () => rows.map(row => readFormAmount(row.amount, currency) ?? 0),
    [rows, currency],
  );
  // The server's own check, from the money core: within one minor unit of the currency.
  const { remaining, balanced } = checkSplit(totalAmount, amounts, currency);

  const updateRow = useCallback((index: number, field: keyof SplitPartRow, value: string) => {
    setRows(prev => prev.map((row, i) => (i === index ? { ...row, [field]: value } : row)));
  }, []);

  const addRow = useCallback(() => {
    setRows(prev => (prev.length >= MAX_SPLIT_PARTS ? prev : [...prev, emptyRow()]));
  }, []);

  const removeRow = useCallback((index: number) => {
    setRows(prev => (prev.length <= MIN_SPLIT_PARTS ? prev : prev.filter((_, i) => i !== index)));
  }, []);

  const distributeEvenly = useCallback(() => {
    setRows(prev => {
      const values = distributeEvenAmounts(totalAmount, prev.length, digits);
      return prev.map((row, i) => ({ ...row, amount: values[i] ?? '' }));
    });
  }, [totalAmount, digits]);

  const buildParts = useCallback(
    (): SplitPartInput[] =>
      rows.map((row, i) => ({
        amount: amounts[i],
        ...(row.categoryId ? { categoryId: row.categoryId } : {}),
      })),
    [rows, amounts],
  );

  return {
    rows,
    digits,
    remaining,
    balanced,
    canSave: balanced && amounts.length >= MIN_SPLIT_PARTS && amounts.every(a => a > 0),
    updateRow,
    addRow,
    removeRow,
    distributeEvenly,
    buildParts,
  };
}
