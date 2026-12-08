import { sumConverted } from '@/modules/dashboard/opening-balance';
import { UnratedRowsError } from '@/modules/insights/analyzers/unrated-rows';

const asNumber = async (amount: string) => Number(amount);

describe('sumConverted', () => {
  it('adds what each row converts to', async () => {
    expect(
      await sumConverted(
        [
          { currency: 'EUR', balance: '100' },
          { currency: 'EUR', balance: '5' },
        ],
        asNumber,
      ),
    ).toBe(105);
  });

  it('is unknown, not a smaller sum, while an account has an unrated row', async () => {
    await expect(
      sumConverted(
        [
          { currency: 'EUR', balance: '100' },
          { currency: 'XTS', balance: '0', unrated: true },
        ],
        asNumber,
      ),
    ).rejects.toBeInstanceOf(UnratedRowsError);
  });
});
