'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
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
/** To `digits` decimals, without the float tail (12.345 * 1000 is 12344.999…). */
const roundTo = (value: number, digits: number): number =>
  Math.round(Number((value * 10 ** digits).toPrecision(15))) / 10 ** digits;
const parseAmount = (value: string): number => Number.parseFloat(value) || 0;

/** Even split in the currency's minor units, the remainder absorbed by the last row. */
export function distributeEvenAmounts(total: number, count: number, digits = 2): string[] {
  const scale = 10 ** digits;
  const base = Math.floor(Number(((total * scale) / count).toPrecision(15))) / scale;
  const values = Array.from({ length: count }, () => base.toFixed(digits));
  values[count - 1] = roundTo(total - base * (count - 1), digits).toFixed(digits);
  return values;
}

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

  const amounts = useMemo(() => rows.map(row => parseAmount(row.amount)), [rows]);
  const remaining = roundTo(totalAmount - amounts.reduce((sum, value) => sum + value, 0), digits);
  // Within one minor unit, as the server checks it: a cent, a fils (#1139).
  const balanced = Math.abs(remaining) <= 10 ** -digits;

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
      rows.map(row => ({
        amount: parseAmount(row.amount),
        ...(row.categoryId ? { categoryId: row.categoryId } : {}),
      })),
    [rows],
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
