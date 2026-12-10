import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { TopMerchantsDrillDown } from './TopMerchantsDrillDown';

vi.mock('@/app/(main)/statements/components/analytics/AnalyticsSourceBadge', () => ({
  AnalyticsSourceBadge: () => <span>source-badge</span>,
}));

const baseProps: ComponentProps<typeof TopMerchantsDrillDown> = {
  selectedRow: {
    id: 'merchant-1',
    merchant: 'GitHub',
    sourceType: 'receipt',
    sourceChannel: 'receipt',
    flowType: 'spend',
    count: 1,
    total: 39,
    average: 39,
    lastDate: '2026-03-16',
    currency: 'USD',
  },
  drillDownRecords: [
    {
      id: 'receipt-1',
      sourceChannel: 'receipt',
      amount: 39,
      currencyValue: 'USD',
      dateValue: '2026-03-16',
      workspaceName: 'Admin workspace',
    },
  ],
  onClose: () => {},
  currency: 'KZT',
  sourceLabels: {
    sourceBank: 'Bank',
    sourceCrypto: 'Crypto',
    sourceManual: 'Manual',
    sourceReceipt: 'Receipt',
  },
  labels: {
    drillDown: 'Drill-down',
    close: 'Close',
    noOperations: 'No operations',
    lastOperation: 'Last operation',
    source: 'Source',
    workspace: 'Workspace',
    amount: 'Amount',
  },

};

describe('TopMerchantsDrillDown', () => {
  it('uses record currency for drill-down rows instead of workspace currency', () => {
    render(<TopMerchantsDrillDown {...baseProps} />);
    const html = document.body.innerHTML;

    expect(html).toContain('39');
    expect(html).toContain('$');
    expect(html).not.toContain('KZT');
  });

  it('keeps focus inside the dialog and closes on Escape', () => {
    const onClose = vi.fn();
    render(<TopMerchantsDrillDown {...baseProps} onClose={onClose} />);

    const dialog = screen.getByRole('dialog', { name: 'GitHub - Drill-down' });
    expect(dialog.parentElement?.contains(document.activeElement)).toBe(true);

    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on a click in the dimmed area but not inside the dialog', () => {
    const onClose = vi.fn();
    render(<TopMerchantsDrillDown {...baseProps} onClose={onClose} />);
    const dialog = screen.getByRole('dialog', { name: 'GitHub - Drill-down' });

    fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(dialog.parentElement as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows a busy placeholder, not "no operations", while the operations load', () => {
    render(<TopMerchantsDrillDown {...baseProps} drillDownRecords={[]} loading />);

    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByText('No operations')).toBeNull();
  });

  it('says there are no operations only once they have loaded empty', () => {
    render(<TopMerchantsDrillDown {...baseProps} drillDownRecords={[]} />);

    expect(screen.getByText('No operations')).toBeTruthy();
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
  });
});
