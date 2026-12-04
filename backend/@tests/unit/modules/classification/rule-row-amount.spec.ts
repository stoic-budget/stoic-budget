import { RuleNotifyService } from '../../../../src/modules/classification/services/rule-notify.service';

describe('the amount a rule notification names', () => {
  const amountOf = (row: object) =>
    (RuleNotifyService.prototype as any).eventOf('ws-1', {
      row,
      rule: { id: 'rule-1', name: 'ACME' },
      memberId: 'member-1',
    }).amount;

  it.each([
    [{ debit: '0.00', credit: '100.00' }, 100],
    [{ debit: '45.90', credit: '0.00' }, 45.9],
    [{ debit: null, credit: null, amount: '12.00' }, 12],
    [{ debit: '0.00', credit: null, amount: null }, 0],
  ])('reads %o as %s', (row, amount) => {
    expect(amountOf(row)).toBe(amount);
  });
});
