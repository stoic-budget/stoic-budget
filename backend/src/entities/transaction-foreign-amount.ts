import { Column } from 'typeorm';
import { EXCHANGE_RATE_SCALE, MONEY_SCALE } from '../common/utils/money-scale.util';

/** The columns a row keeps about the amount it moved in another currency. */
export abstract class TransactionForeignAmount {
  @Column({ name: 'exchange_rate', type: 'decimal', ...EXCHANGE_RATE_SCALE, nullable: true })
  exchangeRate: number | null;

  @Column({ name: 'amount_foreign', type: 'decimal', ...MONEY_SCALE, nullable: true })
  amountForeign: number | null;

  /** The currency `amountForeign` is in. Null is unknown (rows saved before this column): never the row's currency or the workspace's. */
  @Column({ name: 'amount_foreign_currency', type: 'varchar', length: 10, nullable: true })
  amountForeignCurrency: string | null;
}
