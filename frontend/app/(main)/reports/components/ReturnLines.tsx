'use client';

import { Box, Table, TableBody, TableCell, TableHead, TableRow } from '@mui/material';
import type React from 'react';
import { PRIVATE_CLASS } from '@/app/components/ui/private-amount';
import { useIntlayer } from '@/app/i18n';
import { formatMoney, lineCounterparty, type TaxReturnLine } from './tax-return.helpers';

const DIRECTION_LABEL: Record<
  string,
  'directionOutput' | 'directionInput' | 'directionReverseCharge'
> = {
  output: 'directionOutput',
  input: 'directionInput',
  reverse_charge: 'directionReverseCharge',
};

/**
 * The return's lines, row by row. A row paying invoices at several rates is
 * one line per rate (#1127), told apart by the rate next to the counterparty.
 */
export function ReturnLines({
  lines,
  currency,
}: {
  lines: TaxReturnLine[];
  currency: string;
}): React.ReactElement {
  const t = useIntlayer('taxReturnView');
  return (
    <Box sx={{ overflowX: 'auto' }}>
      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell>{t.colDate}</TableCell>
            <TableCell>{t.colCounterparty}</TableCell>
            <TableCell>{t.colKind}</TableCell>
            <TableCell align="right">{t.colTax}</TableCell>
            <TableCell align="right">{t.colRate}</TableCell>
            <TableCell align="right">
              {t.colInCurrency.value.replace('{currency}', currency)}
            </TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {lines.map(line => (
            <TableRow key={`${line.transactionId}:${line.ratePercent ?? ''}`}>
              <TableCell>{line.date}</TableCell>
              <TableCell>{lineCounterparty(line)}</TableCell>
              <TableCell>
                {DIRECTION_LABEL[line.direction]
                  ? t[DIRECTION_LABEL[line.direction]]
                  : line.direction}
              </TableCell>
              <TableCell align="right" className={PRIVATE_CLASS}>
                {formatMoney(line.taxAmount, line.currency)}
              </TableCell>
              <TableCell align="right">
                {line.exchangeRate === 1 ? '—' : line.exchangeRate}
              </TableCell>
              <TableCell align="right" className={PRIVATE_CLASS}>
                {formatMoney(line.taxAmountConverted, currency)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Box>
  );
}
