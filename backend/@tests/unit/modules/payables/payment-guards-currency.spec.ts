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
  it('refuses a CLF payment or fee past 250 billion, even when the bill owes more', () => {
    const owed = 900_000_000_000;
    expect(() => assertPaymentFits(250_000_000_001, 0, owed, 'CLF')).toThrow(BadRequestException);
    expect(() => assertPaymentFits(10, 250_000_000_001, owed, 'CLF')).toThrow(BadRequestException);
    expect(() => assertPaymentFits(250_000_000_000, 0, owed, 'CLF')).not.toThrow();
    expect(() => assertPaymentFits(250_000_000_001, 0, owed, 'EUR')).not.toThrow();
  });
});
