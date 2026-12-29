import { Column } from 'typeorm';
import { TransactionForeignAmount } from './transaction-foreign-amount';

/** What a row keeps about being staking income. */
export abstract class CryptoRewardColumns extends TransactionForeignAmount {
  /** Interest or a staking reward an exchange paid, read from its file. */
  @Column({ name: 'crypto_reward', type: 'boolean', default: false })
  cryptoReward: boolean;
}
