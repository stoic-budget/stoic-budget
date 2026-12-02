import { AuditAction, type AuditEvent } from '@/entities/audit-event.entity';
import { changesOf, normalize } from '@/modules/transactions/services/transaction-history-changes';

const event = (before: Record<string, unknown>, after: Record<string, unknown>) =>
  ({ action: AuditAction.UPDATE, diff: { before, after }, meta: {} }) as unknown as AuditEvent;

describe("transaction history in the currency's minor units (#1139)", () => {
  it('shows a one-fils change of a KWD amount', () => {
    const changes = changesOf(
      event({ amount: '12.345', currency: 'KWD' }, { amount: '12.346', currency: 'KWD' }),
    );
    expect(changes).toEqual([{ field: 'amount', before: '12.345', after: '12.346' }]);
  });

  it('compares two-decimal amounts in cents, as before', () => {
    expect(normalize('amount', '42.5000', 'EUR')).toBe('42.50');
    expect(normalize('amount', 289)).toBe('289.00');
    expect(changesOf(event({ amount: '42.50', currency: 'EUR' }, { amount: '42.5000', currency: 'EUR' }))).toEqual([]);
  });
});
