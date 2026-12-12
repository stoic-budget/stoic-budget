'use client';

import Box from '@mui/material/Box';
import type React from 'react';
import { PRIVATE_CLASS, PrivateAmount } from '@/app/components/ui/private-amount';
import { useCategoryName } from '@/app/lib/use-category-name';
import { CategoryNameLink } from './CashFlowTreemap';
import type { useCashFlowMap } from './useCashFlowMap';

type Text = (key: string, fallback: string) => string;

/** A change in spending, in grey: more spending is not an alarm. */
function Delta({
  amount,
  previous,
  formatAmount,
}: {
  amount: number;
  previous: number | null;
  formatAmount: (value: number) => string;
}): React.JSX.Element | null {
  if (previous === null) return null;
  const delta = amount - previous;
  if (Math.round(delta * 100) === 0) return <span>—</span>;
  return (
    <PrivateAmount>
      {delta > 0 ? '+' : '−'}
      {formatAmount(Math.abs(delta))}
    </PrivateAmount>
  );
}

type CashFlowData = NonNullable<ReturnType<typeof useCashFlowMap>['data']>;

/**
 * The categories as numbers: amounts right-aligned in tabular figures, the
 * earlier period named by its dates, the change in grey.
 */
export function CategoryTable({
  data,
  previousLabel,
  text,
  formatTile,
}: {
  data: CashFlowData;
  previousLabel: string;
  text: Text;
  formatTile: (value: number) => string;
}): React.JSX.Element {
  const categoryName = useCategoryName();
  // The period before is unknown while a rate is missing: no column rather than zeros.
  const compare = data.previous !== null && data.previous.income !== null;
  const row = (
    key: string,
    name: string,
    amount: number | null,
    previous: number | null,
    child: boolean,
    incomplete = false,
  ) => (
    <tr key={key}>
      <td style={child ? { paddingLeft: 24, color: 'var(--text-muted)' } : { fontWeight: 500 }}>
        <CategoryNameLink id={key.split(':').at(-1) ?? key} name={name} />
      </td>
      {/* Spending with no exchange rate is left out of this figure: a dash, never the part that has one. */}
      <td className={`num ${PRIVATE_CLASS}`}>
        {incomplete || amount === null ? '—' : formatTile(amount)}
      </td>
      {compare && <td className={`num muted ${PRIVATE_CLASS}`}>{formatTile(previous ?? 0)}</td>}
      {compare && (
        <td className="num muted">
          {incomplete || amount === null ? (
            '—'
          ) : (
            <Delta amount={amount} previous={previous} formatAmount={formatTile} />
          )}
        </td>
      )}
    </tr>
  );
  return (
    <Box
      component="table"
      sx={{
        width: '100%',
        borderCollapse: 'collapse',
        '& th': {
          textAlign: 'left',
          py: 1,
          fontSize: 13,
          fontWeight: 500,
          color: 'var(--text-muted)',
        },
        '& td': { py: 1, borderTop: 1, borderColor: 'divider', fontSize: 14 },
        '& .num': { textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 500 },
        '& .muted': { color: 'var(--text-muted)', fontWeight: 400 },
      }}
    >
      <thead>
        <tr>
          <th>{text('cfCategory', 'Category')}</th>
          <th className="num">{text('cfThisPeriod', 'This period')}</th>
          {compare && <th className="num">{previousLabel}</th>}
          {compare && <th className="num">{text('cfChange', 'Change')}</th>}
        </tr>
      </thead>
      <tbody>
        {data.expense.categories.flatMap(category => [
          row(
            category.id,
            categoryName(category.name),
            category.amount,
            category.previousAmount,
            false,
            category.incomplete,
          ),
          ...category.children.map(child =>
            row(
              `${category.id}:${child.id}`,
              categoryName(child.name),
              child.amount,
              child.previousAmount,
              true,
              child.incomplete,
            ),
          ),
        ])}
      </tbody>
    </Box>
  );
}
