import { Column } from 'typeorm';
import { TransactionForeignAmount } from './transaction-foreign-amount';

/** What a row keeps about being the fee of a transfer. */
export abstract class TransferFeeColumns extends TransactionForeignAmount {
  /**
   * Set on a fee booked beside a transfer: the leg that was sent. The fee goes
   * when that leg does (database cascade) and when the transfer is unpaired.
   */
  @Column({ name: 'transfer_fee_of_id', type: 'uuid', nullable: true })
  transferFeeOfId: string | null;
}
