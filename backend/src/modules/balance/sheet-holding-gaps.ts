import { In, type Repository } from 'typeorm';
import type { BalanceAccount } from '../../entities/balance-account.entity';
import { InvestmentHolding } from '../../entities/investment-holding.entity';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { unratedHoldingAccounts } from '../investments/unrated-holdings';

/** The sheet's lines that keep holdings, and which of them hold something with no rate. */
export async function sheetHoldingGaps(
  accountRepository: Repository<BalanceAccount>,
  rates: ExchangeRatesService,
  accounts: BalanceAccount[],
  currency: string,
  date: string,
) {
  const ids = accounts.filter(account => account.accountKind).map(account => account.id);
  const holdings = ids.length
    ? await accountRepository.manager
        .getRepository(InvestmentHolding)
        .find({ where: { workspaceId: accounts[0].workspaceId, accountId: In(ids) } })
    : [];
  return unratedHoldingAccounts(holdings, currency, date, rates);
}
