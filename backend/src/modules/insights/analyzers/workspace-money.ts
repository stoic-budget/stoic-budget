import type { Repository } from 'typeorm';
import type { Workspace } from '../../../entities/workspace.entity';
import { convertRows, loadDayConverter, wasLeftOut } from '../../exchange-rates/day-converter';
import type { ExchangeRatesService } from '../../exchange-rates/exchange-rates.service';
import { normalizeCurrency } from '../../goals/goal-money.util';
import { UnratedRowsError } from './unrated-rows';

/**
 * The workspace currency, and a converter into it for `rows` that come per
 * currency, so 500 UAH is never read as 500 of the workspace's money. A row
 * with a `day` converts at that day's rate, as the dashboard and Reports count
 * it; one without, at today's. A row in a currency with no rate throws `UnratedRowsError`: an insight
 * built on a figure that leaves it out would state a wrong number, so none is given (`skipWhenUnrated`).
 */
export async function workspaceMoney<T extends { currency: string | null; day?: string }>(
  workspaceRepository: Repository<Workspace>,
  exchangeRatesService: ExchangeRatesService,
  workspaceId: string,
  rows: T[],
): Promise<{ currency: string; convert: (row: T, amount: string | number) => number }> {
  // A row may be a bucket: `count` rows that each moved `amount` (see convertRows).
  const workspace = await workspaceRepository.findOne({
    where: { id: workspaceId },
    select: {
      id: true,
      currency: true,
    },
  });
  const currency = normalizeCurrency(workspace?.currency);
  type Rows = { count?: string | number };
  const days = rows.map(row => ({ currency: row.currency ?? currency, day: row.day }));
  const convert = await loadDayConverter(exchangeRatesService, currency, days, workspaceId);
  return {
    currency,
    convert: (row, amount) => {
      const own = { amount, currency: row.currency ?? currency, day: row.day };
      const converted = convertRows(convert, { ...own, count: (row as Rows).count }, currency);
      if (wasLeftOut(convert, own, converted)) throw new UnratedRowsError(own.currency);
      return converted;
    },
  };
}
