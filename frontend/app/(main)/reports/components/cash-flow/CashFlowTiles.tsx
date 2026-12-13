'use client';

import Box from '@mui/material/Box';
import type React from 'react';
import { CashFlowTile } from './CashFlowTile';
import { TILES_PANEL_SX } from './cash-flow-panel';
import type { CashFlowMapData } from './useCashFlowMap';

/**
 * The share of what came in that was not spent. Nothing earned leaves nothing
 * to save a share of, so 0; spending more than came in is a negative rate.
 */
function savingsRate(income: number | null, expense: number | null): number | null {
  if (income === null || expense === null) return null;
  return income > 0 ? ((income - expense) / income) * 100 : 0;
}

/** Income, spending, net and savings rate, and the transfers when they are asked for. */
export function CashFlowTiles({
  data,
  previousLabel,
  text,
  formatWhole,
  formatAmount,
  formatPercent,
}: {
  data: CashFlowMapData;
  previousLabel: string;
  text: (key: string, fallback: string) => string;
  formatWhole: (value: number) => string;
  formatAmount: (value: number) => string;
  formatPercent: (value: number) => string;
}): React.JSX.Element {
  const tiles = [
    {
      key: 'cfIncome',
      fallback: 'Income',
      value: data.income.total,
      previous: data.previous?.income,
      nothing: text('cfNoIncome', 'No income recorded'),
    },
    {
      key: 'cfSpending',
      fallback: 'Spending',
      value: data.expense.total,
      previous: data.previous?.expense,
      nothing: text('cfNoSpending', 'No spending recorded'),
    },
    {
      key: 'cfNet',
      fallback: 'Net',
      value: data.net,
      previous: data.previous?.net,
      nothing: null,
      showDelta: true,
    },
    {
      key: 'cfSavingsRate',
      fallback: 'Savings rate',
      value: savingsRate(data.income.total, data.expense.total),
      previous: data.previous
        ? savingsRate(data.previous.income, data.previous.expense)
        : undefined,
      nothing: null,
      format: formatPercent,
    },
    ...(data.includeTransfers
      ? [
          {
            key: 'cfTransfers',
            fallback: 'Transfers & investments',
            value: data.transfers,
            previous: undefined,
            nothing: null,
            footnote: text('cfTransfersNote', 'Not in Income, Spending or Net'),
          },
        ]
      : []),
  ];
  return (
    <Box sx={TILES_PANEL_SX}>
      {tiles.map(item => (
        <CashFlowTile
          key={item.key}
          label={text(item.key, item.fallback)}
          value={item.value}
          previous={item.previous ?? null}
          nothing={item.nothing}
          showDelta={'showDelta' in item && item.showDelta === true}
          footnote={'footnote' in item ? item.footnote : undefined}
          previousLabel={previousLabel}
          vsTemplate={text('cfVsPeriod', 'vs {{amount}} in {{period}}')}
          formatWhole={item.format ?? formatWhole}
          formatAmount={item.format ?? formatAmount}
        />
      ))}
    </Box>
  );
}
