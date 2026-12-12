// @vitest-environment jsdom
import { expectRateLink } from '@/app/test/rate-link';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { aggregateValuesOf, MIXED_CURRENCIES } from '../hooks/useTableAggregates';
import { formatStoredDate } from '@/app/lib/user-format-store';
import { formatCellText, withConvertedFormulas } from './cells/formatCell';
import type { CustomTableColumn } from '../utils/types';
import { AggregateFooter } from './AggregateFooter';
import { GroupSummary } from './GroupSummary';
import { SummariesBar } from './SummariesBar';

const amount = { key: 'amount', title: 'Amount', type: 'currency', config: { currency: 'USD' } } as CustomTableColumn;
const mixed = 'Several currencies';
const converted = { atTodayRate: "at today's rate", noRateFor: 'no rate for {{codes}}' };
const footerLabels = { noTotal: 'No total', mixedCurrencies: mixed, aggregates: { sum: 'Sum' }, ...converted } as never;
const groupLabels = { title: 'Groups', empty: 'Empty', rows: '{{count}} rows', loading: 'Loading', mixedCurrencies: mixed, atRateOf: 'at the rate of {{date}}', ...converted };

describe('money totals over several currencies (#648)', () => {
  it('shows the footer total as several currencies, not a sum', () => {
    render(
      <AggregateFooter
        column={amount}
        fallbackCurrency="USD"
        aggregates={{ amount: 'sum' }}
        aggregateValues={aggregateValuesOf([{ col: 'amount', value: null, mixedCurrencies: true }])}
        onAggregateChange={vi.fn()}
        labels={{ noTotal: 'No total', mixedCurrencies: mixed, aggregates: { sum: 'Sum' } } as never}
      />,
    );

    expect(screen.getByText(mixed)).toBeTruthy();
    expect(screen.queryByText(/mixed-currencies/)).toBeNull();
  });

  it('says so for a group whose rows are in several currencies', () => {
    render(
      <GroupSummary
        groupColumn={{ ...amount, key: 'shop', title: 'Shop', type: 'text' } as CustomTableColumn}
        columns={[amount]}
        groups={[
          {
            key: 'ACME Store',
            count: 2,
            aggregates: [{ col: 'amount', fn: 'sum', value: null, mixedCurrencies: true }],
          },
        ]}
        loading={false}
        fallbackCurrency="USD"
        onPick={vi.fn()}
        labels={groupLabels}
      />,
    );

    expect(screen.getByText(new RegExp(mixed))).toBeTruthy();
  });

  it('shows a total over rows in one currency in that currency, not the column\'s', () => {
    render(
      <AggregateFooter
        column={amount}
        fallbackCurrency="USD"
        aggregates={{ amount: 'sum' }}
        aggregateValues={aggregateValuesOf([{ col: 'amount', value: 3500, currency: 'ILS' }])}
        onAggregateChange={vi.fn()}
        labels={{ noTotal: 'No total', mixedCurrencies: mixed, aggregates: { sum: 'Sum' } } as never}
      />,
    );
    render(
      <GroupSummary
        groupColumn={{ ...amount, key: 'code', title: 'Currency', type: 'text' } as CustomTableColumn}
        columns={[amount]}
        groups={[{ key: 'ILS', count: 1, aggregates: [{ col: 'amount', fn: 'sum', value: 3500, currency: 'ILS' }] }]}
        loading={false}
        fallbackCurrency="USD"
        onPick={vi.fn()}
        labels={groupLabels}
      />,
    );

    expect(screen.getAllByText(/₪/)).toHaveLength(2);
    expect(screen.queryByText(/\$/)).toBeNull();
  });

  it('shows a total converted at today\'s rate in that currency, and says so with what it left out', () => {
    render(
      <AggregateFooter
        column={amount}
        fallbackCurrency="USD"
        aggregates={{ amount: 'sum' }}
        aggregateValues={aggregateValuesOf([
          { col: 'amount', value: 1100, currency: 'EUR', convertedAtTodayRate: true, missingRates: ['XTS'] },
        ])}
        onAggregateChange={vi.fn()}
        labels={footerLabels}
      />,
    );

    const footer = screen.getByText(/≈/);
    expect(footer.textContent).toMatch(/€/);
    expect(footer.getAttribute('title')).toBe("at today's rate · no rate for XTS");
  });

  it('labels a converted group total and a converted summary', () => {
    render(
      <GroupSummary
        groupColumn={{ ...amount, key: 'shop', title: 'Shop', type: 'text' } as CustomTableColumn}
        columns={[amount]}
        groups={[
          {
            key: 'ACME Store',
            count: 2,
            aggregates: [{ col: 'amount', fn: 'sum', value: 57, currency: 'EUR', convertedAtTodayRate: true }],
          },
        ]}
        loading={false}
        fallbackCurrency="USD"
        onPick={vi.fn()}
        labels={groupLabels}
      />,
    );
    render(
      <SummariesBar
        tableId="table-1"
        columns={[amount]}
        items={[
          {
            id: 's1',
            title: 'Total',
            expression: 'SUM([amount])',
            resultType: 'number',
            value: 310,
            error: null,
            currency: 'EUR',
            convertedAtTodayRate: true,
            missingRates: ['XTS'],
          },
        ]}
        saving={false}
        onUpsert={vi.fn()}
        onRemove={vi.fn()}
        draft={null}
        onDraftChange={vi.fn()}
        labels={{ title: 'Summaries', edit: 'Edit', remove: 'Remove', ...converted } as never}
      />,
    );

    expect(screen.getByText("at today's rate")).toBeTruthy();
    expect(screen.getByText("at today's rate · no rate for XTS")).toBeTruthy();
    expect(screen.getAllByText(/€/).length).toBeGreaterThanOrEqual(2);
  });

  it('names the currencies without a rate when none of them could be converted', () => {
    render(
      <AggregateFooter
        column={amount}
        fallbackCurrency="USD"
        aggregates={{ amount: 'sum' }}
        aggregateValues={aggregateValuesOf([
          { col: 'amount', value: null, mixedCurrencies: true, missingRates: ['XTB', 'XTS'] },
        ])}
        onAggregateChange={vi.fn()}
        labels={footerLabels}
      />,
    );
    render(
      <GroupSummary
        groupColumn={{ ...amount, key: 'shop', title: 'Shop', type: 'text' } as CustomTableColumn}
        columns={[amount]}
        groups={[
          {
            key: 'ACME Store',
            count: 2,
            aggregates: [{ col: 'amount', fn: 'sum', value: null, mixedCurrencies: true, missingRates: ['XTS'] }],
          },
        ]}
        loading={false}
        fallbackCurrency="USD"
        onPick={vi.fn()}
        labels={groupLabels}
      />,
    );

    expect(screen.getByText('no rate for XTB, XTS')).toBeTruthy();
    expect(screen.getByText(/no rate for XTS/)).toBeTruthy();
    expect(screen.queryByText(mixed)).toBeNull();
    expect(screen.getAllByRole('link', { name: 'Set a rate' })).toHaveLength(2);
    expectRateLink();
  });

  it('shows a converted formula cell with "≈", the currency and the day of its rate', () => {
    const total = { key: 'total', title: 'Total', type: 'formula', config: { expression: 'SUM([amount])' } } as CustomTableColumn;
    const double = { ...total, key: 'double', config: { expression: '[amount] * 2' } } as CustomTableColumn;
    const [converted, plain] = withConvertedFormulas(
      [total, double],
      { convertedColumns: ['total'], convertedCurrency: 'EUR', convertedDate: '2026-11-30' },
      'at the rate of {{date}}',
    );
    const row = { id: 'r1', data: { total: 1100, double: 40 } } as never;
    const yesNo = { yes: 'Yes', no: 'No' };

    expect(formatCellText(converted, row, 'USD', yesNo)).toBe(
      `≈ €1,100.00 · at the rate of ${formatStoredDate(new Date('2026-11-30T00:00:00'))}`,
    );
    expect(formatCellText(plain, row, 'USD', yesNo)).toBe('40');
    expect(withConvertedFormulas([total], null, 'at the rate of {{date}}')[0]).toBe(total);
  });

});

describe('a total with one currency unrated is a dash, with the currency named', () => {
  it('in a summary, a group and the footer', () => {
    render(
      <AggregateFooter
        column={amount}
        fallbackCurrency="USD"
        aggregates={{ amount: 'sum' }}
        aggregateValues={aggregateValuesOf([
          { col: 'amount', value: null, mixedCurrencies: true, missingRates: ['XTS'] },
        ])}
        onAggregateChange={vi.fn()}
        labels={footerLabels}
      />,
    );
    expect(screen.getByText(/no rate for XTS/)).toBeTruthy();

    render(
      <SummariesBar
        tableId="table-1"
        columns={[amount]}
        items={[
          {
            id: 's1',
            title: 'Total',
            expression: 'SUM([amount])',
            resultType: 'number',
            value: null,
            error: null,
            missingRates: ['XTS'],
          },
        ]}
        saving={false}
        onUpsert={vi.fn()}
        onRemove={vi.fn()}
        draft={null}
        onDraftChange={vi.fn()}
        labels={{ title: 'Summaries', edit: 'Edit', remove: 'Remove', ...converted } as never}
      />,
    );
    expect(screen.getByText('—')).toBeTruthy();
    expect(screen.getAllByText(/no rate for XTS/).length).toBeGreaterThan(1);

    render(
      <GroupSummary
        groupColumn={{ ...amount, key: 'shop', title: 'Shop', type: 'text' } as CustomTableColumn}
        columns={[amount]}
        groups={[
          {
            key: 'ACME Store',
            count: 2,
            aggregates: [{ col: 'amount', fn: 'sum', value: null, mixedCurrencies: true, missingRates: ['XTS'] }],
          },
        ]}
        loading={false}
        fallbackCurrency="USD"
        onPick={vi.fn()}
        labels={groupLabels}
      />,
    );
    expect(screen.getAllByText(/no rate for XTS/).length).toBeGreaterThan(1);
  });
});


describe('a formula over a currency with no rate', () => {
  it('offers to set the rate', () => {
    render(
      <SummariesBar
        tableId="table-1"
        columns={[amount]}
        items={[
          {
            id: 's1',
            title: 'Total',
            expression: 'SUM([amount])',
            resultType: 'number',
            value: null,
            error: null,
            missingRates: ['XTS'],
          },
        ]}
        saving={false}
        onUpsert={vi.fn()}
        onRemove={vi.fn()}
        draft={null}
        onDraftChange={vi.fn()}
        labels={{ title: 'Summaries', edit: 'Edit', remove: 'Remove', ...converted } as never}
      />,
    );

    expectRateLink();
  });
});
