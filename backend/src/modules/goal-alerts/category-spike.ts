import type { Repository } from 'typeorm';
import type { Transaction } from '../../entities/transaction.entity';
import type { Workspace } from '../../entities/workspace.entity';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { monthBounds } from '../insights/analyzers/month-bounds';
import { loadSpendingHistory } from '../insights/analyzers/spending-history';
import { findCategoryAnomalies } from '../insights/analyzers/wealth-signals';
import type { NotificationParam } from '../notifications/notification-params';
import { dayKey } from '../pay-period/pay-period-dates';

interface Deps {
  transactionRepository: Repository<Transaction>;
  workspaceRepository: Repository<Workspace>;
  exchangeRatesService: ExchangeRatesService;
}

/**
 * The category furthest above its usual month, by the Advice page's own rule,
 * or null. A fact of the current calendar month, while a goal's pace reads the
 * months before it: the message keeps the two apart and promises nothing.
 */
export async function categorySpike(
  deps: Deps,
  workspaceId: string,
  now: Date,
): Promise<NotificationParam | null> {
  const history = await loadSpendingHistory(deps, workspaceId, now);
  const [top] = findCategoryAnomalies(history);
  if (!top) return null;
  return {
    kind: 'categorySpike',
    category: top.categoryName,
    since: dayKey(monthBounds(now, 0).start),
    amount: top.current,
    usual: top.usual,
    currency: history.currency,
  };
}
