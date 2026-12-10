'use client';

import { SetRateLink } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import { PrivateAmount } from '@/app/components/ui/private-amount';
import type { TableGroup } from '../hooks/useTableGroups';
import { type ConvertedLabels, convertedNote } from '../utils/convertedNote';
import { formatCellNumber } from '../utils/numberFormat';
import type { CustomTableColumn } from '../utils/types';
import { numberFormatFor } from './cells/formatCell';

interface GroupSummaryProps {
  groupColumn: CustomTableColumn;
  columns: CustomTableColumn[];
  groups: TableGroup[];
  loading: boolean;
  fallbackCurrency: string;
  onPick: (key: string | null) => void;
  labels: GroupSummaryLabels;
}

export const GROUP_LABEL_KEYS = [
  'title',
  'empty',
  'rows',
  'loading',
  'mixedCurrencies',
  'atTodayRate',
  'noRateFor',
  'atRateOf',
] as const;

export type GroupSummaryLabels = ConvertedLabels &
  Record<Exclude<(typeof GROUP_LABEL_KEYS)[number], keyof ConvertedLabels>, string>;

const fill = (template: string, count: number) => template.replace('{{count}}', String(count));

/** Group totals for the active "group by" column; a click filters the grid. */
export function GroupSummary({
  groupColumn,
  columns,
  groups,
  loading,
  fallbackCurrency,
  onPick,
  labels,
}: GroupSummaryProps) {
  const formatAggregate = (
    col: string,
    value: number | string | null,
    fn: string,
    currency?: string,
  ) => {
    const found = columns.find(c => c.key === col);
    // A group's rows in one currency are shown in it (#648), not in the column's.
    const column =
      found && currency ? { ...found, config: { ...(found.config ?? {}), currency } } : found;
    if (typeof value !== 'number') {
      return value ?? '—';
    }
    return formatCellNumber(
      value,
      column && fn !== 'count' ? numberFormatFor(column, fallbackCurrency) : {},
    );
  };
  // A total of a currency column is money; a count is not.
  const isMoneyAggregate = (col: string, value: number | string | null, fn: string) =>
    typeof value === 'number' &&
    fn !== 'count' &&
    columns.find(c => c.key === col)?.type === 'currency';
  return (
    <section className="seneca-ct__groups" aria-label={labels.title}>
      <h3 className="seneca-ct__groups-title">
        {labels.title}: {groupColumn.title}
      </h3>
      {loading ? <p className="seneca-ct__groups-hint">{labels.loading}</p> : null}
      {!loading && groups.length === 0 ? (
        <p className="seneca-ct__groups-hint">{labels.empty}</p>
      ) : null}
      <ul className="seneca-ct__groups-list">
        {groups.map(group => (
          <li key={group.key ?? '__null'}>
            <button type="button" className="seneca-ct__group" onClick={() => onPick(group.key)}>
              <span className="seneca-ct__group-key">{group.key ?? labels.empty}</span>
              <span className="seneca-ct__group-count">{fill(labels.rows, group.count)}</span>
              {group.aggregates.map(item => (
                <span key={`${item.col}:${item.fn}`} className="seneca-ct__group-agg">
                  {columns.find(c => c.key === item.col)?.title ?? item.col}:{' '}
                  {item.mixedCurrencies ? (
                    item.missingRates?.length ? (
                      labels.noRateFor.replace('{{codes}}', item.missingRates.join(', '))
                    ) : (
                      labels.mixedCurrencies
                    )
                  ) : isMoneyAggregate(item.col, item.value, item.fn) ? (
                    <>
                      <PrivateAmount>
                        {formatAggregate(item.col, item.value, item.fn, item.currency)}
                      </PrivateAmount>
                      {/* Rows in several currencies, each converted at today's rate (#648). */}
                      {item.convertedAtTodayRate ? (
                        <span className="seneca-ct__converted-note">
                          {convertedNote(labels, item.missingRates)}
                        </span>
                      ) : null}
                    </>
                  ) : (
                    formatAggregate(item.col, item.value, item.fn)
                  )}
                </span>
              ))}
            </button>
          </li>
        ))}
      </ul>
      {/* Under the list, not in a row: a row is a button. */}
      {groups.some(group => group.aggregates.some(item => item.missingRates?.length)) ? (
        <p className="seneca-ct__groups-hint">
          <SetRateLink
            gaps={groups.flatMap(group => group.aggregates.flatMap(item => item.missing ?? []))}
          />
        </p>
      ) : null}
    </section>
  );
}
