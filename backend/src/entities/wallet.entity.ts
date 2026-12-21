import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  type Relation,
  UpdateDateColumn,
} from 'typeorm';
import { MONEY_SCALE } from '../common/utils/money-scale.util';
import { Transaction } from './transaction.entity';
import { User } from './user.entity';
import { Workspace } from './workspace.entity';
import { WorkspaceMember } from './workspace-member.entity';

/**
 * What kind of account it is. Decides where it sits on the Accounts page, whether
 * its balance is an asset or a debt, and whether it counts as spendable money.
 */
export const WALLET_TYPES = [
  'checking',
  'cash',
  'savings',
  'deposit',
  'brokerage',
  'credit_card',
  'loan',
] as const;
export type WalletType = (typeof WALLET_TYPES)[number];

/** Debts: their balance is what is owed, kept below zero. */
export const DEBT_WALLET_TYPES: readonly WalletType[] = ['credit_card', 'loan'];

/** Money that can be spent today: safe-to-spend and the forecast start here. */
export const SPENDABLE_WALLET_TYPES: readonly WalletType[] = ['checking', 'cash', 'credit_card'];

/** Money to fall back on: what can be spent today plus savings and deposits. */
export const RESERVE_WALLET_TYPES: readonly WalletType[] = [
  ...SPENDABLE_WALLET_TYPES,
  'savings',
  'deposit',
];

@Entity('wallets')
@Check('CHK_wallets_credit_limit_card_only', `"type" = 'credit_card' OR "credit_limit" IS NULL`)
export class Wallet {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(
    () => User,
    user => user.wallets,
  )
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @ManyToOne(() => Workspace, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'workspace_id' })
  workspace: Relation<Workspace>;

  @Column({ name: 'workspace_id', type: 'uuid' })
  workspaceId: string;

  @Column()
  name: string;

  @Column({ type: 'varchar', length: 16, default: 'checking' })
  type: WalletType;

  @Column({ type: 'varchar', name: 'account_number', nullable: true })
  accountNumber: string | null;

  @Column({ type: 'varchar', name: 'bank_name', nullable: true })
  bankName: string | null;

  @Column()
  currency: string;

  @Column({ name: 'initial_balance', type: 'decimal', ...MONEY_SCALE, default: 0 })
  initialBalance: number;

  /**
   * A credit card's limit, in the account's currency; null for every other type.
   * Shown as what is left to spend, never counted in a balance or total.
   */
  @Column({ name: 'credit_limit', type: 'decimal', ...MONEY_SCALE, nullable: true })
  creditLimit: string | null;

  @Column({ name: 'is_active', default: true })
  isActive: boolean;

  /**
   * Whether the account counts in net worth. Off for money that is not the
   * household's wealth (held for someone else, a child's account, a business
   * float): it still counts in cash flow, budgets, reports and the forecast.
   */
  @Column({ name: 'include_in_net_worth', default: true })
  includeInNetWorth: boolean;

  /**
   * Whose account this is in the household; NULL means shared. Transactions
   * imported into the wallet start with the same owner.
   */
  @ManyToOne(() => WorkspaceMember, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'owner_member_id' })
  ownerMember: Relation<WorkspaceMember | null>;

  @Column({ name: 'owner_member_id', type: 'uuid', nullable: true })
  ownerMemberId: string | null;

  /**
   * New rows of this account are born hidden from the other members, as if its
   * owner had hidden each one (`Transaction.isPrivate`). Only ever true with an
   * owner, and cleared when the account changes hands. Not retroactive.
   */
  @Column({ name: 'keep_private', default: false })
  keepPrivate: boolean;

  /**
   * The last day the person held the balance against the bank's and it
   * matched, with the bank's figure: "Checked against the bank on …".
   */
  @Column({ name: 'balance_checked_at', type: 'date', nullable: true })
  balanceCheckedAt: string | null;

  @Column({
    name: 'balance_checked_amount',
    type: 'decimal',
    ...MONEY_SCALE,
    nullable: true,
  })
  balanceCheckedAmount: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  // Relations
  @OneToMany(
    () => Transaction,
    transaction => transaction.wallet,
  )
  transactions: Relation<Transaction[]>;
}
