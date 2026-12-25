import {
  AfterUpdate,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  type Relation,
  UpdateDateColumn,
} from 'typeorm';
import { resetWorkspaceZoneCache } from '../common/utils/workspace-time-zone.util';
import { AuthSession } from './auth-session.entity';
import { Branch } from './branch.entity';
import { Category } from './category.entity';
import type { DataEntryType } from './data-entry.entity';
import { Statement } from './statement.entity';
import { TelegramReport } from './telegram-report.entity';
import { Wallet } from './wallet.entity';
import { Workspace } from './workspace.entity';
import { WorkspaceMember } from './workspace-member.entity';

export enum UserRole {
  ADMIN = 'admin',
  USER = 'user',
  VIEWER = 'viewer',
}

export enum DateFormatPreference {
  /** Derive the date order from the interface language. */
  AUTO = 'auto',
  DMY = 'dmy',
  MDY = 'mdy',
  YMD = 'ymd',
}

export enum UiDensity {
  COMFORTABLE = 'comfortable',
  COMPACT = 'compact',
}

export enum ThemePreference {
  LIGHT = 'light',
  DARK = 'dark',
  SYSTEM = 'system',
}

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  email: string;

  @Column({ name: 'password_hash', select: false })
  passwordHash: string;

  /** False for an account made by single sign-on until its owner sets a password by reset. */
  @Column({ name: 'password_set', type: 'boolean', default: true })
  passwordSet: boolean;

  @Column()
  name: string;

  @Column({ name: 'locale', type: 'varchar', length: 8, default: 'en' })
  locale: string;

  @Column({ name: 'time_zone', type: 'varchar', length: 64, nullable: true })
  timeZone: string | null;

  @Column({
    name: 'date_format',
    type: 'varchar',
    length: 8,
    default: DateFormatPreference.AUTO,
  })
  dateFormat: DateFormatPreference;

  /** 0 = Sunday … 6 = Saturday; null follows the interface language. */
  @Column({ name: 'first_day_of_week', type: 'smallint', nullable: true })
  firstDayOfWeek: number | null;

  @Column({ name: 'ui_density', type: 'varchar', length: 16, default: UiDensity.COMFORTABLE })
  uiDensity: UiDensity;

  /** Turns off non-essential transitions and animations across the interface. */
  @Column({ name: 'reduce_motion', type: 'boolean', default: false })
  reduceMotion: boolean;

  /** The daily-quote banner above the pages. The advice itself is unaffected. */
  @Column({ name: 'show_daily_quote', type: 'boolean', default: true })
  showDailyQuote: boolean;

  /**
   * Thumbs on daily quotes by catalogue id: 1 up, -1 down, and the reader's day
   * it was given. Written only by one jsonb UPDATE in DailyQuoteService, never
   * by a whole-row save.
   */
  @Column({
    name: 'quote_votes',
    type: 'jsonb',
    default: () => "'{}'::jsonb",
    update: false,
    select: false,
  })
  quoteVotes: Record<string, { vote: 1 | -1; on: string }>;

  /** Overviews show whole units; off shows every amount with cents. */
  @Column({ name: 'round_amounts', type: 'boolean', default: true })
  roundAmounts: boolean;

  @Column({
    name: 'theme_preference',
    type: 'varchar',
    length: 16,
    default: ThemePreference.SYSTEM,
  })
  themePreference: ThemePreference;

  /** Tile style id picked on a receipt map. Null follows the server default. */
  @Column({ name: 'map_style_preference', type: 'varchar', length: 64, nullable: true })
  mapStylePreference: string | null;

  @Column({ name: 'onboarding_completed_at', type: 'timestamptz', nullable: true, default: null })
  onboardingCompletedAt: Date | null;

  /**
   * When the user accepted the no-warranty disclaimer. NULL means they have not
   * yet, which is the state every account starts in.
   */
  @Column({ name: 'disclaimer_accepted_at', type: 'timestamptz', nullable: true, default: null })
  disclaimerAcceptedAt: Date | null;

  /**
   * Which revision of the text they accepted. A consent record without this is
   * worthless the first time the wording changes, since there is no way to tell
   * what the user actually agreed to.
   */
  @Column({
    name: 'disclaimer_version',
    type: 'varchar',
    length: 20,
    nullable: true,
    default: null,
  })
  disclaimerVersion: string | null;

  /**
   * When the user closed the welcome tutorial. NULL means it opens by itself,
   * which only new accounts get: existing ones were backfilled by the migration.
   * Written only by UsersService.markWelcomeTutorialSeen's conditional UPDATE, so a
   * whole-row save elsewhere cannot write back a NULL it loaded before the close.
   */
  @Column({
    name: 'welcome_tutorial_seen_at',
    type: 'timestamptz',
    nullable: true,
    default: null,
    update: false,
  })
  welcomeTutorialSeenAt: Date | null;

  /**
   * Page hints closed so far: page id → the highest hint version seen there. A
   * page shows only the steps added after that version. Written only by
   * UsersService.markPageHintsSeen / resetPageHints with conditional SQL, for the
   * same reason as welcomeTutorialSeenAt: a whole-row save must not write back a
   * map it loaded before a hint was closed.
   */
  @Column({
    name: 'page_hints_seen',
    type: 'jsonb',
    default: () => "'{}'::jsonb",
    update: false,
  })
  pageHintsSeen: Record<string, number>;

  /**
   * The newest changelog entry the user has seen: its stable id from changelog.json.
   * The What's new badge and dialog show only entries dated after changelogSeenAt.
   * Both written only by ChangelogSeenService's forward-only UPDATE, for the same
   * reason as welcomeTutorialSeenAt.
   */
  @Column({
    name: 'changelog_seen_id',
    type: 'varchar',
    length: 80,
    nullable: true,
    default: null,
    update: false,
  })
  changelogSeenId: string | null;

  /**
   * The date of that entry, which orders entries. A new account starts at its
   * sign-up time, so it is not greeted with older releases; accounts older than
   * the column are NULL and see the latest release once.
   */
  @Column({
    name: 'changelog_seen_at',
    type: 'timestamptz',
    nullable: true,
    default: () => 'now()',
    update: false,
  })
  changelogSeenAt: Date | null;

  /** Base32 TOTP secret, encrypted at rest. Set during setup, before 2FA is confirmed. */
  @Column({ name: 'two_factor_secret', type: 'text', nullable: true, select: false })
  twoFactorSecret: string | null;

  /** Non-null only after the user confirmed a code — 2FA is active from this moment. */
  /** The last TOTP time step a login spent: a code works once, not for its whole window. */
  @Column({ name: 'two_factor_last_step', type: 'integer', nullable: true, select: false })
  twoFactorLastStep: number | null;

  @Column({ name: 'two_factor_enabled_at', type: 'timestamptz', nullable: true, default: null })
  twoFactorEnabledAt: Date | null;

  /** HMAC-SHA256 hashes of the unused recovery codes. */
  @Column({
    name: 'two_factor_recovery_codes',
    type: 'jsonb',
    nullable: false,
    default: () => "'[]'::jsonb",
    select: false,
  })
  twoFactorRecoveryCodes: string[];

  /**
   * A deleted account's old address, kept only until it has left the audit trail: a
   * redaction that failed or never ran is finished from it (#1877). Null otherwise.
   */
  @Column({
    name: 'pending_redaction_address',
    type: 'varchar',
    nullable: true,
    default: null,
    select: false,
  })
  pendingRedactionAddress: string | null;

  @Column({ name: 'token_version', type: 'int', default: 0 })
  tokenVersion: number;

  @Column({ type: 'varchar', nullable: true })
  company: string | null;

  @Column({
    type: 'enum',
    enum: UserRole,
    default: UserRole.USER,
  })
  role: UserRole;

  @ManyToOne(() => Workspace, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'workspace_id' })
  workspace: Relation<Workspace | null>;

  @Column({ name: 'workspace_id', type: 'uuid', nullable: true })
  workspaceId: string | null;

  @Column({ name: 'last_workspace_id', type: 'uuid', nullable: true })
  lastWorkspaceId: string | null;

  @Column({ type: 'varchar', name: 'avatar_url', nullable: true })
  avatarUrl: string | null;

  @Column({ type: 'varchar', name: 'telegram_id', nullable: true })
  telegramId: string | null;

  @Column({ type: 'varchar', name: 'telegram_chat_id', nullable: true })
  telegramChatId: string | null;

  /**
   * The workspace the Telegram bot serves: the one open when the chat was
   * connected. Null for chats connected before it was recorded, which keep
   * using the registration workspace.
   */
  @Column({ name: 'telegram_workspace_id', type: 'uuid', nullable: true })
  telegramWorkspaceId: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  /** Set when the account is deleted; TypeORM hides these rows from every find. */
  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;

  @Column({ type: 'timestamp', name: 'last_login', nullable: true })
  lastLogin: Date | null;

  @Column({ name: 'is_active', default: true })
  isActive: boolean;

  @Column({
    type: 'jsonb',
    nullable: true,
    default: null,
  })
  permissions: string[] | null;

  @Column({
    name: 'data_entry_hidden_base_tabs',
    type: 'jsonb',
    nullable: false,
    default: () => "'[]'::jsonb",
  })
  dataEntryHiddenBaseTabs: DataEntryType[];

  // Relations
  @OneToMany(
    () => Statement,
    statement => statement.user,
  )
  statements: Relation<Statement[]>;

  @OneToMany(
    () => TelegramReport,
    report => report.user,
  )
  telegramReports: Relation<TelegramReport[]>;

  @OneToMany(
    () => Category,
    category => category.user,
  )
  categories: Relation<Category[]>;

  @OneToMany(
    () => Branch,
    branch => branch.user,
  )
  branches: Relation<Branch[]>;

  @OneToMany(
    () => Wallet,
    wallet => wallet.user,
  )
  wallets: Relation<Wallet[]>;

  @OneToMany(
    () => WorkspaceMember,
    membership => membership.user,
  )
  workspaceMemberships: Relation<WorkspaceMember[]>;

  @OneToMany(
    () => AuthSession,
    authSession => authSession.user,
  )
  authSessions: Relation<AuthSession[]>;
  /** The cached time zone may be this one's: the next read looks it up again. */
  @AfterUpdate()
  forgetCachedTimeZone(): void {
    resetWorkspaceZoneCache();
  }
}
