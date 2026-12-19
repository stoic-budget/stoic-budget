import { describe, expect, it } from 'vitest';
import { detectAppFormat, nearestAppFormat } from '../../../../src/modules/entity-imports/apps/app-formats';
import { parseAppFile } from '../../../../src/modules/entity-imports/apps/app-parse';

const PLAN_HEADERS = ['Month', 'Category Group', 'Category', 'Assigned', 'Activity', 'Available'];
const OLD_PLAN_HEADERS = ['Month', 'Category Group', 'Category', 'Budgeted', 'Activity', 'Available'];

describe('app formats', () => {
  it('reads the older "Budgeted" column as "Assigned"', () => {
    for (const headers of [PLAN_HEADERS, OLD_PLAN_HEADERS]) {
      const found = detectAppFormat(headers);
      expect(found?.format).toBe('ynab-plan');
      expect(found?.columns.get('assigned')).toBe(3);
    }
  });

  it('budgets come across from a plan that says "Budgeted"', () => {
    const csv = [
      OLD_PLAN_HEADERS.join(','),
      'Dec 2026,Everyday,Groceries,"$250.00",-$80.00,$170.00',
    ].join('\n');
    const parsed = parseAppFile(
      { fileName: 'plan.csv', buffer: new TextEncoder().encode(csv) },
      new Map(),
    );

    expect(parsed.app).toBe('ynab');
    expect(parsed.kind).toBe('plan');
    expect(parsed.budgets).toEqual([
      expect.objectContaining({ category: 'Groceries', assigned: 250, month: '2026-12' }),
    ]);
  });

  it('names the format a file came closest to and the column it lacks', () => {
    const headers = ['Month', 'Category Group', 'Category', 'Planned', 'Activity', 'Available'];
    expect(detectAppFormat(headers)).toBeNull();
    expect(nearestAppFormat(headers)).toEqual({ app: 'ynab', kind: 'plan', missing: ['assigned'] });

    const parsed = parseAppFile(
      { fileName: 'plan.csv', buffer: new TextEncoder().encode(`${headers.join(',')}\n`) },
      new Map(),
    );
    expect(parsed.nearest).toEqual({ app: 'ynab', kind: 'plan', missing: ['assigned'] });
  });

  it('says nothing for a file that resembles no export', () => {
    expect(nearestAppFormat(['Name', 'Qty', 'Price'])).toBeNull();
    expect(nearestAppFormat(['Date', 'Amount'])).toBeNull();
    // an ordinary bank CSV shares common names with Actual, but is not its export
    expect(nearestAppFormat(['Date', 'Payee', 'Category', 'Amount', 'Notes'])).toBeNull();
    expect(nearestAppFormat(['Account', 'Date', 'Payee', 'Category', 'Amount'])).toBeNull();
    expect(
      nearestAppFormat(['Date', 'Payee', 'Category', 'Amount', 'Memo', 'Account']),
    ).toBeNull();
  });
});
