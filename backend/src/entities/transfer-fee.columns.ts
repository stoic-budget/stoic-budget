import { Column } from 'typeorm';
import { CryptoRewardColumns } from './crypto-reward.columns';

/** What a row keeps about being the fee of a transfer. */
export abstract class TransferFeeColumns extends CryptoRewardColumns {
  /**
   * Set on a fee booked beside a transfer: the leg that was sent. The fee goes
   * when that leg does (database cascade) and when the transfer is unpaired.
   */
  @Column({ name: 'transfer_fee_of_id', type: 'uuid', nullable: true })
  transferFeeOfId: string | null;
}
