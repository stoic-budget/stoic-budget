import { BadRequestException } from '@nestjs/common';
import { outstandingOf, round2 } from '@/modules/payables/payable-money';
import { assertPaymentFits } from '@/modules/payables/payment-guards';

describe('payable money follows the bill\'s currency (#1216)', () => {
  it('keeps a KWD bill to the fils: 12.345 less 2.120 paid is 10.225 outstanding', () => {
    expect(outstandingOf({ amount: 12.345, paidAmount: 2.12, currency: 'KWD' } as never)).toBe(10.225);
    expect(round2(12.345, 'KWD')).toBe(12.345);
  });

  it('keeps a USD or JPY bill as before', () => {
    expect(outstandingOf({ amount: 12.34, paidAmount: 2.1, currency: 'USD' } as never)).toBe(10.24);
    expect(round2(12.345)).toBe(12.35);
    expect(round2(1500.4, 'JPY')).toBe(1500.4);
  });

  it('lets a payment overshoot by half a minor unit at most: 5 fils over is refused for KWD, not for USD', () => {
    expect(() => assertPaymentFits(10.23, 0, 10.225, 'KWD')).toThrow(BadRequestException);
    expect(() => assertPaymentFits(10.2254, 0, 10.225, 'KWD')).not.toThrow();
    expect(() => assertPaymentFits(10.23, 0, 10.225, 'USD')).not.toThrow();
  });
});
