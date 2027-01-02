import {
  AfterLoad,
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  JoinTable,
  ManyToMany,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  type Relation,
  UpdateDateColumn,
} from 'typeorm';

type JsonObject = Record<string, unknown>;

import { normalizeFilename } from '../common/utils/filename.util';
import { MONEY_SCALE } from '../common/utils/money-scale.util';
import { nulFreeTransformer } from '../common/utils/nul-chars.util';
import { BankName } from './bank-name';
import { Category } from './category.entity';
import { Folder } from './folder.entity';
import { Tag } from './tag.entity';
import { Transaction } from './transaction.entity';
import { User } from './user.entity';
import { Wallet } from './wallet.entity';
import { Workspace } from './workspace.entity';

export { BankName };

export enum StatementStatus {
  UPLOADED = 'uploaded',
  PROCESSING = 'processing',
  PARSED = 'parsed',
  VALIDATED = 'validated',
  COMPLETED = 'completed',
  /**
   * Parsed, but the balance did not reconcile. Excluded from analytics until a
   * user confirms the discrepancy via `POST /statements/:id/confirm-balance`.
   */
  NEEDS_REVIEW = 'needs_review',
  ERROR = 'error',
}

/**
 * Where a statement sits in the review workflow (Submit → Approve → Pay).
 * Separate from `status`, which tracks parsing. Moves go through
 * `POST /statements/stage`, which enforces the allowed transitions.
 */
export enum StatementStage {
  SUBMIT = 'submit',
  APPROVE = 'approve',
  PAY = 'pay',
}

export enum FileType {
  PDF = 'pdf',
  XLSX = 'xlsx',
  CSV = 'csv',
  IMAGE = 'image',
  DOCX = 'docx',
  /** Interchange formats banks export besides CSV; detected by extension and content. */
  OFX = 'ofx',
  QIF = 'qif',
  CAMT = 'camt',
  MT940 = 'mt940',
  /** A structured e-invoice (XRechnung, UBL or CII) uploaded as the XML itself. */
  XML = 'xml',
}

@Entity('statements')
export class Statement {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(
    () => User,
    user => user.statements,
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

  @ManyToOne(() => Folder, { nullable: true })
  @JoinColumn({ name: 'folder_id' })
  folder: Relation<Folder | null>;

  @Column({ name: 'folder_id', type: 'uuid', nullable: true })
  folderId: string | null;

  @Column({ name: 'file_name' })
  fileName: string;

  @Column({ name: 'file_path' })
  filePath: string;

  @Column({ name: 'file_data', type: 'bytea', nullable: true, select: false })
  fileData: Buffer | null;

  @Column({
    name: 'file_type',
    type: 'enum',
    enum: FileType,
  })
  fileType: FileType;

  @Column({ name: 'file_size' })
  fileSize: number;

  @Column({ name: 'file_hash' })
  fileHash: string;

  @Column({
    name: 'bank_name',
    type: 'enum',
    enum: BankName,
  })
  bankName: BankName;

  @Column({ type: 'varchar', name: 'account_number', nullable: true })
  accountNumber: string | null;

  @Column({ name: 'statement_date_from', type: 'date', nullable: true })
  statementDateFrom: Date | null;

  @Column({ name: 'statement_date_to', type: 'date', nullable: true })
  statementDateTo: Date | null;

  @Column({
    type: 'enum',
    enum: StatementStatus,
    default: StatementStatus.UPLOADED,
  })
  status: StatementStatus;

  @Column({
    type: 'enum',
    enum: StatementStage,
    enumName: 'statements_stage_enum',
    default: StatementStage.SUBMIT,
  })
  stage: StatementStage;

  // Both carry text read out of the file, which may hold a NUL Postgres refuses.
  @Column({ name: 'error_message', type: 'text', nullable: true, transformer: nulFreeTransformer })
  errorMessage: string | null;

  @Column({ name: 'total_transactions', default: 0 })
  totalTransactions: number;

  @Column({ name: 'total_debit', type: 'decimal', ...MONEY_SCALE, default: 0 })
  totalDebit: number;

  @Column({ name: 'total_credit', type: 'decimal', ...MONEY_SCALE, default: 0 })
  totalCredit: number;

  @Column({ name: 'balance_start', type: 'decimal', ...MONEY_SCALE, nullable: true })
  balanceStart: number | null;

  @Column({ name: 'balance_end', type: 'decimal', ...MONEY_SCALE, nullable: true })
  balanceEnd: number | null;

  @Column()
  currency: string;

  @ManyToOne(() => Category, { nullable: true })
  @JoinColumn({ name: 'category_id' })
  category: Relation<Category | null>;

  @Column({ name: 'category_id', type: 'uuid', nullable: true })
  categoryId: string | null;

  /**
   * The user's account this statement belongs to. Its rows take the account
   * from here, so a whole file moves between accounts at once.
   */
  @ManyToOne(() => Wallet, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'wallet_id' })
  wallet: Relation<Wallet | null>;

  @Column({ name: 'wallet_id', type: 'uuid', nullable: true })
  walletId: string | null;

  /**
   * A file can print several accounts. The upload holds the first; every
   * other account is a statement of its own on the same file, pointing back at
   * the upload, with its place among the file's accounts.
   */
  @ManyToOne(() => Statement, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'source_statement_id' })
  sourceStatement: Relation<Statement | null>;

  @Column({ name: 'source_statement_id', type: 'uuid', nullable: true })
  sourceStatementId: string | null;

  @Column({ name: 'source_account_index', type: 'smallint', nullable: true })
  sourceAccountIndex: number | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @Column({ type: 'timestamp', name: 'processed_at', nullable: true })
  processedAt: Date | null;

  @Column({ name: 'deleted_at', type: 'timestamp', nullable: true })
  deletedAt: Date | null;

  @Column({ name: 'parsing_attempts', default: 0 })
  parsingAttempts: number;

  @Column({
    name: 'parsing_details',
    type: 'jsonb',
    nullable: true,
    transformer: nulFreeTransformer,
  })
  parsingDetails: {
    detectedBank?: string;
    detectedFormat?: string;
    detectedBy?: string;
    detectedEvidence?: string[];
    otherBankMentions?: string[];
    parserUsed?: string;
    parserVersion?: string;
    totalLinesProcessed?: number;
    transactionsFound?: number;
    transactionsCreated?: number;
    transactionsDeduplicated?: number;
    transactionsFlaggedDuplicate?: number;
    errors?: string[];
    warnings?: string[];
    /** A PDF that does not open without its password: nothing was read from it. */
    passwordRequired?: boolean;
    /** A file cut short, or not a PDF: nothing was read from it. */
    fileDamaged?: boolean;
    /** A whole PDF that nothing on the server can open: nothing was read from it. */
    fileUnreadable?: boolean;
    /** The accounts after the first in a file that prints several; each is imported on its own. */
    otherAccounts?: Array<{
      index: number;
      accountNumber: string;
      currency: string;
      transactions: number;
    }>;
    metadataExtracted?: {
      accountNumber?: string;
      dateFrom?: string;
      dateTo?: string;
      balanceStart?: number;
      balanceEnd?: number;
      currency?: string;
      /** The file printed no currency, so `currency` is the workspace's guess (#1574). */
      currencyAssumed?: boolean;
      rawHeader?: string;
      normalizedHeader?: string;
      periodLabel?: string;
      institution?: string;
      locale?: string;
    };
    validation?: {
      passed: boolean;
      warnings: string[];
      /** Why it was held for review, one code per warning (statement-validation.helper). */
      reasonCodes?: string[];
      balanceCheck?: {
        expectedEnd?: number;
        actualEnd?: number;
        difference?: number;
        tolerance?: number;
      };
    };
    /** The decimal mark the person chose for this file's three-decimal figures (not its account's); kept through re-reads. */
    decimalMark?: '.' | ',';
    /** The parser's checks of its own reading (ParseCheck), passed or not. */
    checks?: Array<{ code: string; passed: boolean; detail?: Record<string, string | number> }>;
    /** The file's layout as words, with its fingerprint (pdf-layout-fingerprint.helper). */
    layout?: {
      fingerprint: string;
      headings: string[];
      unknownWords: string[];
      mentionedBank?: string;
      taughtTemplate?: string;
    };
    droppedSamples?: Array<{
      reason: string;
      transaction?: JsonObject;
    }>;
    balanceConfirmation?: {
      confirmedBy: string;
      confirmedAt: string;
    };
    crossStatementDuplicates?: {
      groups: number;
      marked: number;
    };
    /** In the trash when its parse ended: a restore finishes the import; see RestoredImportService. */
    trashedWhileParsed?: boolean;
    /** Transfer legs paired right after the import; see TransferPairingService. */
    transferPairs?: {
      found: number;
      paired: number;
    };
    importPreview?: JsonObject;
    importCommit?: JsonObject;
    processingTime?: number; // milliseconds
    logEntries?: Array<{ timestamp: string; level: string; message: string }>;
    manualCategorySelectionRequired?: boolean;
    /** Pulled from a bank feed (bank sync), not uploaded by a person; kept through a fresh read. */
    bankSync?: boolean;
    /** The branch the upload named (API, webhook, MCP): its rows' branch unless a rule names one. */
    uploadBranchId?: string;
  } | null;

  // Relations
  @OneToMany(
    () => Transaction,
    transaction => transaction.statement,
  )
  transactions: Relation<Transaction[]>;

  @ManyToMany(
    () => Tag,
    tag => tag.statements,
    { cascade: true },
  )
  @JoinTable({
    name: 'statement_tags',
    joinColumn: { name: 'statement_id', referencedColumnName: 'id' },
    inverseJoinColumn: { name: 'tag_id', referencedColumnName: 'id' },
  })
  tags: Relation<Tag[]>;

  @AfterLoad()
  normalizeFileNameAfterLoad() {
    if (this.fileName) {
      this.fileName = normalizeFilename(this.fileName);
    }
  }
}
