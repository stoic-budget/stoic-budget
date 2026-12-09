'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import apiClient from '@/app/lib/api';
import { roundConvertedRow } from '@/app/lib/currency';
import { type ContractInput, checkContract } from '@/app/lib/query-fn-schema';

type RecordWithCurrency = {
  amount?: number;
  currencyValue?: string | null;
  dateValue?: string | null;
};

/** The record's ISO day, or '' (today's rate) for a date typed in another shape. */
const dayOf = (date: string | null | undefined): string => {
  const day = (date ?? '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : '';
};
/** Amounts per request: about 70 bytes each, well under the server's 1 MB body limit. */
const CHUNK = 2000;
const keyOf = (currency: string, day: string, amount: number): string =>
  `${currency}:${day}:${amount}`;

/**
 * Amounts in `targetCurrency`, each record at the rate of its own day, as Reports
 * do, so a leaderboard and the cash-flow map beside it agree. The server's core
 * converts and rounds every record's amount (one request for all of them); the
 * browser only looks the answer up. An amount whose currency has no rate that
 * day is left out (0), never counted 1:1: so is one whose answer has not
 * arrived yet, and every one of a request that failed (#646), as the tab's
 * warning says.
 */
export function useCurrencyConversion(
  records: RecordWithCurrency[],
  targetCurrency: string,
): {
  convert: (
    amount: number,
    currency: string | null | undefined,
    date: string | null | undefined,
  ) => number;
  /** Currencies some record needed a rate for and none exists: their amounts are left out. */
  unrated: string[];
  /** The same, for a subset of the records (the period on screen). */
  unratedIn: (subset: RecordWithCurrency[]) => string[];
} {
  const [answers, setAnswers] = useState<Record<string, number | null>>({});
  // An answer belongs to the currency it was asked in: a change of target never reads an old one.
  const slot = useCallback((key: string) => `${targetCurrency}#${key}`, [targetCurrency]);

  const itemsKey = useMemo(() => {
    const set = new Set(
      records.flatMap(record => {
        const currency = (record.currencyValue || '').trim().toUpperCase();
        return currency && currency !== targetCurrency && record.amount !== undefined
          ? [keyOf(currency, dayOf(record.dateValue), record.amount)]
          : [];
      }),
    );
    return Array.from(set).sort().join('|');
  }, [records, targetCurrency]);

  useEffect(() => {
    const keys = itemsKey ? itemsKey.split('|') : [];
    if (keys.length === 0) {
      return;
    }
    let cancelled = false;

    const load = async (): Promise<void> => {
      const items = keys.map(key => {
        const [currency, day, amount] = key.split(':');
        return { amount: Number(amount), currency, date: day || null };
      });
      try {
        // The server reads at most 1 MB a request: send the amounts in chunks.
        const results: Array<{ converted: number | null; missing?: boolean }> = [];
        for (let start = 0; start < items.length; start += CHUNK) {
          const body = {
            items: items.slice(start, start + CHUNK),
            targetCurrency,
          } satisfies ContractInput<'BulkConvertBody'>;
          const response = await apiClient.post('/exchange-rates/convert', body);
          const answer = await checkContract(
            'BulkConversion',
            response.data,
            '/exchange-rates/convert',
          );
          results.push(...answer.results);
        }
        if (cancelled) {
          return;
        }
        setAnswers(prev => {
          const next = { ...prev };
          keys.forEach((key, index) => {
            const result = results[index];
            next[slot(key)] = !result || result.missing ? null : result.converted;
          });
          return next;
        });
      } catch {
        // No answer: those amounts stay out, as missing ones do, not at face value.
        if (!cancelled) {
          setAnswers(prev => {
            const next = { ...prev };
            for (const key of keys) {
              next[slot(key)] ??= null;
            }
            return next;
          });
        }
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [itemsKey, targetCurrency, slot]);

  const convert = useCallback(
    (
      amount: number,
      currency: string | null | undefined,
      date: string | null | undefined,
    ): number => {
      const source = (currency || '').trim().toUpperCase();
      // A row already in the target still rounds once, as the reports round each row.
      if (!source || source === targetCurrency) {
        return roundConvertedRow(amount, targetCurrency);
      }
      return answers[slot(keyOf(source, dayOf(date), amount))] ?? 0;
    },
    [answers, targetCurrency, slot],
  );

  // Only what the records now on screen need: an answer loaded for an earlier filter is not theirs.
  const unrated = useMemo(() => {
    const wanted = itemsKey ? itemsKey.split('|') : [];
    return [
      ...new Set(wanted.filter(key => answers[slot(key)] === null).map(key => key.split(':')[0])),
    ].sort();
  }, [answers, itemsKey, slot]);

  const unratedIn = useCallback(
    (subset: RecordWithCurrency[]): string[] => {
      const found = subset.flatMap(record => {
        const currency = (record.currencyValue || '').trim().toUpperCase();
        return currency &&
          currency !== targetCurrency &&
          record.amount !== undefined &&
          answers[slot(keyOf(currency, dayOf(record.dateValue), record.amount))] === null
          ? [currency]
          : [];
      });
      return [...new Set(found)].sort();
    },
    [answers, targetCurrency, slot],
  );

  return { convert, unrated, unratedIn };
}
