import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  JoinTable,
  ManyToMany,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
  UpdateDateColumn,
} from 'typeorm';
import { MONEY_SCALE } from '../common/utils/money-scale.util';
import type { LateReason, RecurrenceRule } from '../contracts';
import { Tag } from './tag.entity';
import { Transaction } from './transaction.entity';
import { User } from './user.entity';
import { Wallet } from './wallet.entity';
import { Workspace } from './workspace.entity';

export enum PayableStatus {
  TO_PAY = 'to_pay',
  SCHEDULED = 'scheduled',
  /** Some money has arrived, but not all of it. */
  PARTIALLY_PAID = 'partially_paid',
  PAID = 'paid',
  OVERDUE = 'overdue',
  ARCHIVED = 'archived',
}

export enum PayableSource {
  STATEMENT = 'statement',
  INVOICE = 'invoice',
  MANUAL = 'manual',
}

/** Which way the money flows: something we owe, or something owed to us. */
export enum PayableDirection {
  PAYABLE = 'payable',
  RECEIVABLE = 'receivable',
}

@Entity('payables')
@Index('IDX_payables_workspace_status', ['workspaceId', 'direction', 'status'])
@Index('IDX_payables_workspace_due_date', ['workspaceId', 'dueDate'])
@Index('UQ_payables_series_occurrence', ['workspaceId', 'seriesId', 'occurrenceDate'], {
  unique: true,
  where: '"series_id" IS NOT NULL',
})
export class Payable {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Workspace, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'workspace_id' })
  workspace: Relation<Workspace>;

  @Column({ name: 'workspace_id', type: 'uuid' })
  workspaceId: string;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by_id' })
  createdBy: Relation<User | null>;

  @Column({ name: 'created_by_id', type: 'uuid', nullable: true })
  createdById: string | null;

  @Column({
    type: 'enum',
    enum: PayableDirection,
    default: PayableDirection.PAYABLE,
  })
  direction: PayableDirection;

  /** Counterparty: who we owe for a payable, who owes us for a receivable. */
  @Column({ type: 'varchar', length: 255 })
  vendor: string;

  @Column({ type: 'decimal', ...MONEY_SCALE })
  amount: number;

  @Column({ type: 'varchar', length: 3 })
  currency: string;

  @Column({ name: 'due_date', type: 'date', nullable: true })
  dueDate: Date | null;

  @Column({
    type: 'enum',
    enum: PayableStatus,
    default: PayableStatus.TO_PAY,
  })
  status: PayableStatus;

  @ManyToOne(() => Transaction, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'linked_transaction_id' })
  linkedTransaction: Relation<Transaction | null>;

  @Column({ name: 'linked_transaction_id', type: 'uuid', nullable: true })
  linkedTransactionId: string | null;

  @Column({
    type: 'enum',
    enum: PayableSource,
    default: PayableSource.MANUAL,
  })
  source: PayableSource;

  /** Set with `recurrence`; on older rows (imports, sheets) a bare flag with no rule. */
  @Column({ name: 'is_recurring', type: 'boolean', default: false })
  isRecurring: boolean;

  /** When the bill repeats; every occurrence of a series carries the rule. */
  @Column({ type: 'jsonb', nullable: true })
  recurrence: RecurrenceRule | null;

  /** The series an occurrence belongs to: the id of its first bill. A grouping key, not a link. */
  @Column({ name: 'series_id', type: 'uuid', nullable: true })
  seriesId: string | null;

  /** The day the rule put this occurrence on; moving the due date leaves it. */
  @Column({ name: 'occurrence_date', type: 'date', nullable: true })
  occurrenceDate: string | null;

  /** The series amount, when this occurrence's amount was changed for it alone. */
  @Column({ name: 'base_amount', type: 'decimal', ...MONEY_SCALE, nullable: true })
  baseAmount: string | null;

  @Column({ name: 'skipped_at', type: 'timestamptz', nullable: true })
  skippedAt: Date | null;

  /**
   * Set by the upgrade on a bill whose old "recurring" flag became a series:
   * its next occurrence may be the one date already past since it, once.
   */
  @Column({ name: 'catch_up_once', type: 'boolean', default: false })
  catchUpOnce: boolean;

  /** How many days before the due date the reminder goes out. */
  @Column({ name: 'remind_days_before', type: 'int', default: 3 })
  remindDaysBefore: number;

  @Column({ type: 'text', nullable: true })
  comment: string | null;

  /**
   * The loan account this bill is a payment of: the loan's terms own its rule
   * and amounts, and a payment into the account settles it.
   */
  @ManyToOne(() => Wallet, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'loan_wallet_id' })
  loanWallet?: Relation<Wallet | null>;

  @Column({ name: 'loan_wallet_id', type: 'uuid', nullable: true })
  loanWalletId: string | null;
  /** Why the bill was paid late, as the person said it; null until they do. */
  @Column({ name: 'late_reason', type: 'varchar', length: 32, nullable: true })
  lateReason: LateReason | null;

  @Column({ name: 'late_reason_note', type: 'varchar', length: 200, nullable: true })
  lateReasonNote: string | null;

  @Column({ name: 'statement_id', type: 'uuid', nullable: true })
  statementId: string | null;

  /** Tags from the workspace's shared vocabulary; loaded by the list and single reads. */
  @ManyToMany(() => Tag)
  @JoinTable({
    name: 'payable_tags',
    joinColumn: { name: 'payable_id', referencedColumnName: 'id' },
    inverseJoinColumn: { name: 'tag_id', referencedColumnName: 'id' },
  })
  tags?: Relation<Tag[]>;

  @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
  paidAt: Date | null;

  /**
   * Sum of the payments against it, kept alongside them so a list does not
   * have to aggregate to show what is still outstanding.
   */
  @Column({ name: 'paid_amount', type: 'decimal', ...MONEY_SCALE, default: 0 })
  paidAmount: number;

  /**
   * Not a column: of what was received (or paid), how much has no transaction
   * yet — marked without a wallet or a bank row. Filled in by the list.
   */
  unbookedAmount?: string;

  @Column({ name: 'due_soon_notified_at', type: 'timestamptz', nullable: true })
  dueSoonNotifiedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;
}
