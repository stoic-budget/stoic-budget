import { Injectable } from '@nestjs/common';
import { appDefaultCurrency } from '../../../common/utils/currency.util';
import { roundConvertedRow } from '../../../common/utils/money.util';
import type { TransactionHomeValue } from '../../../contracts';
import { loadDayConverter } from '../../exchange-rates/day-converter';
import { ExchangeRatesService } from '../../exchange-rates/exchange-rates.service';
import { toDateOnly } from '../../wallets/wallet-ledger';
import { TransactionsService } from '../transactions.service';

/** The rate to six significant digits: a tiny one is not rounded to a flat 0. */
const roundRate = (rate: number): number => Number(rate.toPrecision(6)); // not money: a rate

/**
 * A foreign-currency row in the workspace's currency, converted by the same day converter every
 * total uses (`loadDayConverter`, the row's own day), so the drawer and the totals never disagree.
 */
@Injectable()
export class TransactionHomeValueService {
  constructor(
    private readonly transactions: TransactionsService,
    private readonly rates: ExchangeRatesService,
  ) {}

  async homeValue(
    id: string,
    workspaceId: string,
    viewerMemberId: string | null,
  ): Promise<TransactionHomeValue> {
    const row = await this.transactions.findOneFor(id, workspaceId, viewerMemberId);
    const home = (
      (await this.rates.workspaceCurrency(workspaceId)) || appDefaultCurrency()
    ).toUpperCase();
    const from = (row.currency || home).toUpperCase();
    const amount = Number(row.debit) || Number(row.credit);
    if (from === home || !amount) return { value: null };

    const day = toDateOnly(row.transactionDate as unknown as Date) as string;
    const convert = await loadDayConverter(
      this.rates,
      home,
      [{ currency: from, day }],
      workspaceId,
    );
    const converted = convert(amount, from, day);
    const rate = convert(1, from, day);
    // A rate that is missing converts to 0: never shown as a figure.
    const known = converted !== 0 && rate !== 0;
    return {
      value: {
        currency: home,
        day,
        from,
        // Rounded as every converted row is, in the currency's own units.
        amount: known ? roundConvertedRow(converted, home) : null,
        rate: known ? roundRate(rate) : null,
        ...(known ? {} : { missing: [{ currency: from, firstDay: day }] }),
      },
    };
  }
}
