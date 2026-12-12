import { appDefaultCurrency, fillOwnCurrency } from '../../../common/utils/currency.util';
import { redactPrivateRows } from '../../../common/utils/transaction-privacy.util';
import type { Transaction } from '../../../entities/transaction.entity';
import type { ExchangeRatesService } from '../../exchange-rates/exchange-rates.service';

/** Rows as the caller may read them, a row with no currency in the workspace's (all rows share one workspace). */
export async function rowsForAnswer(
  rates: ExchangeRatesService,
  rows: Transaction[],
  viewerMemberId: string | null,
): Promise<Transaction[]> {
  const own = rows[0] && (await rates.workspaceCurrency(rows[0].workspaceId));
  return fillOwnCurrency(redactPrivateRows(rows, viewerMemberId), own || appDefaultCurrency());
}

export async function rowForAnswer(
  rates: ExchangeRatesService,
  row: Promise<Transaction>,
  viewerMemberId: string | null,
): Promise<Transaction> {
  const [answered] = await rowsForAnswer(rates, [await row], viewerMemberId);
  return answered;
}
