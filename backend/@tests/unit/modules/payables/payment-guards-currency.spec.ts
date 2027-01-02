import { BadRequestException } from '@nestjs/common';
import { assertPaymentFits, assertRowHasRoomFor } from '@/modules/payables/payment-guards';

describe('assertRowHasRoomFor in the bill\'s own scale (#1216)', () => {
  const room = (currency: string, total: string, used: string, amount: number) =>
    assertRowHasRoomFor(
      { query: vi.fn().mockResolvedValue([{ currency, total, used }]) } as never,
      { workspaceId: 'ws-1', currency } as never,
      't1',
      amount,
    );

  it('counts a KWD row 12.340 as short for a 12.344 payment, but not a USD one', async () => {
    await expect(room('KWD', '12.3400', '0.0000', 12.344)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(room('USD', '12.3400', '0.0000', 12.344)).resolves.toBeUndefined();
  });

  it('lets a payment that fits to the fils through', async () => {
    await expect(room('KWD', '12.3440', '0.0000', 12.344)).resolves.toBeUndefined();
  });
});

describe('assertPaymentFits against the currency\'s limit (#1725)', () => {
  const owed = 900_000_000_000;
  const over = 100_000_000_001;

  it('refuses a CLF payment past its limit, even when the bill owes more', () => {
    expect(() => assertPaymentFits(over, 0, owed, 'CLF')).toThrow(BadRequestException);
    expect(() => assertPaymentFits(99_999_999_999.9999, 0, owed, 'CLF')).not.toThrow();
    expect(() => assertPaymentFits(over, 0, owed, 'EUR')).not.toThrow();
  });

  it('names the payment, not a fee, in the refusal', () => {
    let refusal: unknown;
    try {
      assertPaymentFits(over, 10, owed, 'CLF');
    } catch (error) {
      refusal = error;
    }
    expect((refusal as BadRequestException).getResponse()).toMatchObject({
      code: 'AMOUNT_TOO_LARGE',
      params: { field: 'amount', currency: 'CLF' },
    });
  });
});
