import { IsNull, LessThanOrEqual, MoreThanOrEqual, type Repository } from 'typeorm';
import type { TaxRate } from '../../entities/tax-rate.entity';
import { toDateOnly } from './jurisdictions.service';

/** The workspace's enabled rates in force on `date`, the default first. */
export function ratesInForce(
  rates: Repository<TaxRate>,
  workspaceId: string,
  date: Date | string,
): Promise<TaxRate[]> {
  const on = toDateOnly(date);

  return rates.find({
    where: [
      { workspaceId, isEnabled: true, validFrom: LessThanOrEqual(on), validTo: IsNull() },
      {
        workspaceId,
        isEnabled: true,
        validFrom: LessThanOrEqual(on),
        validTo: MoreThanOrEqual(on),
      },
    ],
    order: { isDefault: 'DESC', rate: 'ASC', name: 'ASC' },
  });
}
