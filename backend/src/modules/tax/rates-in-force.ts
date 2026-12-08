import { IsNull, LessThanOrEqual, MoreThanOrEqual, type Repository } from 'typeorm';
import { clockToday } from '../../common/utils/workspace-clock.util';
import type { TaxRate } from '../../entities/tax-rate.entity';
import { toDateOnly } from './jurisdictions.service';

/** The workspace's enabled rates in force on `date`, the default first. */
/** The rates in force on `date`, or on the workspace's own today when none is given. */
export async function ratesInForce(
  rates: Repository<TaxRate>,
  workspaceId: string,
  date: Date | string | undefined,
): Promise<TaxRate[]> {
  const on = date ? toDateOnly(date) : await clockToday(rates, workspaceId);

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
