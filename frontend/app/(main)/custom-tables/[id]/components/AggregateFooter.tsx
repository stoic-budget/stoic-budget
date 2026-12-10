'use client';

import { SetRateLink } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import { PRIVATE_CLASS } from '@/app/components/ui/private-amount';
import { Select } from '@/app/components/ui/select';
import {
  aggregateConversion,
  aggregateCurrency,
  aggregateGaps,
  MIXED_CURRENCIES,
} from '../hooks/useTableAggregates';
import { convertedNote } from '../utils/convertedNote';
import { formatCellNumber } from '../utils/numberFormat';
import { AGGREGATE_FNS, type AggregateFn, type CustomTableColumn } from '../utils/types';
import { numberFormatFor } from './cells/formatCell';
import type { TableGridProps } from './TableGrid';

export function AggregateFooter({
  column,
  fallbackCurrency,
  aggregates,
  aggregateValues,
  onAggregateChange,
  labels,
}: Pick<
  TableGridProps,
  'aggregates' | 'aggregateValues' | 'onAggregateChange' | 'fallbackCurrency' | 'labels'
> & {
  column: CustomTableColumn;
}) {
  const fn = aggregates[column.key] ?? '';
  const raw = aggregateValues[column.key];
  // Over rows in one currency, that currency: a filter to ₪ rows shows ₪, not the column's $.
  const code = aggregateCurrency(aggregateValues, column.key);
  const format = numberFormatFor(
    code ? { ...column, config: { ...(column.config ?? {}), currency: code } } : column,
    fallbackCurrency,
  );
  const mixed = raw === MIXED_CURRENCIES;
  // Rows in several currencies, each converted at today's rate first (#648): "≈", and
  // the note (with any currency left out) on hover, as the footer has one line.
  const leftOut = aggregateConversion(aggregateValues, column.key);
  const note = leftOut ? convertedNote(labels, leftOut) : undefined;
  const figure =
    typeof raw === 'number' ? formatCellNumber(raw, fn === 'count' ? {} : format) : (raw ?? '');
  // No currency had a rate: name them rather than "Several currencies".
  const noRate = leftOut?.length ? labels.noRateFor.replace('{{codes}}', leftOut.join(', ')) : '';
  const value = mixed ? noRate || labels.mixedCurrencies : note ? `≈ ${figure}` : figure;
  return (
    <span className={`seneca-ct__footer${fn ? '' : ' seneca-ct__footer--unset'}`}>
      <Select
        size="small"
        variant="standard"
        disableUnderline
        className="seneca-ct__footer-select"
        inputProps={{ 'aria-label': `${labels.noTotal}: ${column.title}` }}
        value={fn}
        onChange={next => onAggregateChange(column.key, (next || null) as AggregateFn | null)}
        options={[
          { value: '', label: labels.noTotal },
          ...AGGREGATE_FNS.map(item => ({ value: item, label: labels.aggregates[item] })),
        ]}
      />
      {fn ? (
        <span
          className={`seneca-ct__footer-value${
            column.type === 'currency' && fn !== 'count' && typeof raw === 'number'
              ? ` ${PRIVATE_CLASS}`
              : ''
          }`}
          title={mixed ? undefined : note}
        >
          {value}
        </span>
      ) : null}
      {fn && leftOut?.length ? (
        <SetRateLink gaps={aggregateGaps(aggregateValues, column.key)} />
      ) : null}
    </span>
  );
}
