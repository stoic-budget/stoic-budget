import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { Transaction } from './transaction.entity';

/**
 * "Someone owes me for this expense": who, and how much of it. One per
 * expense. What is still open is not stored: it is `amount`, held to what the
 * expense costs now (`heldAmount`), less the repayments linked to the expense
 * (`reimbursement_of_id`), so linking a repayment closes the debt without
 * touching this row.
 */
@Entity('owed_amounts')
@Index('IDX_owed_amounts_workspace', ['workspaceId'])
export class OwedAmount {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'workspace_id', type: 'uuid' })
  workspaceId: string;

  @OneToOne(() => Transaction, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'transaction_id' })
  transaction: Relation<Transaction>;

  @Column({ name: 'transaction_id', type: 'uuid', unique: true })
  transactionId: string;

  /** Free text: a name, or a workspace member's. */
  @Column({ name: 'person_name', type: 'varchar', length: 120 })
  personName: string;

  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    transformer: { to: (value: number) => value, from: (value: string) => Number(value) },
  })
  amount: number;

  /** Set by "Write off": the debt is dropped from the list and no longer expected. */
  @Column({ name: 'written_off_at', type: 'timestamptz', nullable: true })
  writtenOffAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
