import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path, { join } from 'node:path';
import { Global, type INestApplication, Module, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import { Schema } from 'effect';
import { generateSync } from 'otplib';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { encryptText } from '../../src/common/utils/encryption.util';
import { BackupRun, BackupRunStatus, BackupRunTrigger } from '../../src/entities/backup-run.entity';
import { Receipt, ReceiptSource, ReceiptStatus } from '../../src/entities/receipt.entity';
import { PEPPOL_DOCTYPES } from '../../src/modules/e-invoices/peppol-ubl-writer';
import {
  TAX_DEADLINE_SOURCE,
  type TaxDeadlineSource,
} from '../../src/modules/tax-reminders/tax-deadline-source';
import {
  Transaction,
  TransactionCategorySource,
  TransactionType,
} from '../../src/entities/transaction.entity';
import {
  Subscription,
  SubscriptionFrequency,
  SubscriptionStatus,
} from '../../src/entities/subscription.entity';
import {
  AccountLedger,
  AdminUserList,
  AgeingReport,
  AllocationSuggestion,
  AvailableCustomTables,
  BackupConfiguration,
  BackupRunList,
  BalanceAccountHistory,
  BalanceHistoryImported,
  BalanceHistoryPointDeleted,
  BalanceSheetResponse,
  BulkAnnotateResult,
  BankSyncConnectionList,
  BudgetImpact,
  BudgetItem,
  BudgetList,
  BusinessProfileResponse,
  CashFlowMap,
  CategoryList,
  CategorySummary,
  CategoryUsageCount,
  Client,
  ClientList,
  CreatedCustomTable,
  CreatedFromSource,
  CreatedWebhookEndpoint,
  CreditNoteList,
  CryptoAddressNamed,
  CryptoCoinChoice,
  CryptoCoinDetail,
  CryptoCoinSearchResult,
  CryptoGains,
  CryptoHistory,
  CryptoNetworkList,
  CryptoSummary,
  CryptoTransactionList,
  CryptoWalletList,
  CurrentUser,
  CustomTableAggregates,
  CustomTableColumnItem,
  CustomTableDetail,
  CustomTableGroups,
  CustomTableItem,
  CustomTableList,
  CustomTableMoneyTotal,
  CustomTableRowItem,
  CustomTableRowPage,
  CustomTableSummaries,
  DailyQuote,
  DashboardCashFlowEntriesResponse,
  DashboardCommitmentsResponse,
  DashboardMonthlyCashFlowResponse,
  DashboardResponse,
  DashboardTrendsResponse,
  DisclaimerStatus,
  DuplicateGroups,
  EntityImportResult,
  BrokerStatementTable,
  ExchangeImportResult,
  ExchangeRateCoverage,
  ExchangeRateQuote,
  ForecastResponse,
  FormulaPreview,
  GoalDetail,
  GoalFlowResponse,
  GoalList,
  GoalPlanResponse,
  GoalPurchaseCandidates,
  GoalWithProgress,
  ImportSuggestion,
  InsightList,
  InvestmentAccountList,
  InvitationPreview,
  Invoice,
  InvoiceDeliveryList,
  InvoiceListPage,
  InvoiceSettings,
  JournalEntryDetail,
  JournalEntryPage,
  JurisdictionRateList,
  LateFeeQuote,
  LedgerAccount,
  LedgerAccountList,
  LedgerIntegrity,
  LedgerSettings,
  LeftToSpend,
  LoginResponse,
  MapStyles,
  MetalReceiptList,
  MetalsSummary,
  MonthGoalList,
  NetWorthResponse,
  NoteCounts,
  NoteItem,
  NoteList,
  NotificationList,
  NotificationPreferences,
  Payable,
  PayableList,
  PayableListPage,
  PayablePaymentList,
  PayablesSummary,
  Payee,
  PayeeChangeResult,
  PayeeFlowRule,
  PayeePendingReview,
  PayeesPage,
  CategorizationRule as CategorizationRuleContract,
  CategorizationRuleApplyResult,
  CategorizationRuleList,
  CategorizationRuleSuggestionList,
  CategorizationRuleTestResult,
  ClassifiedTransaction,
  PaymentCandidateList,
  PeppolLookup,
  PeppolTransmissionList,
  PlanStreak,
  PublicInvoiceView,
  PushPublicKey,
  ReceiptApproval,
  ReceiptListPage,
  ReceiptRecord,
  ReceiptRecordUpdate,
  ReceiptSplitSuggestion,
  ReceiptTax,
  ReceiptTransactionMatches,
  ReconciliationResponse,
  RecoveryCodes,
  RefreshedFromSource,
  ReturnsResponse,
  RegisterResponse,
  ReportHistoryList,
  ReportPreview,
  ReportScheduleList,
  ReviewApproved,
  ReviewInboxByStatement,
  ReviewInboxCounts,
  ReviewInboxPage,
  SearchResponse,
  SharedFileAccess,
  SharedTableRows,
  SharedTableView,
  SourcePreview,
  SpendFlow,
  StatementApproved,
  StatementCopies,
  StatementDetail,
  StoicBalance,
  StorageFileDetails,
  TopLeaderboard,
  StorageFileList,
  StorageFolder,
  StorageFolderList,
  StorageTag,
  StorageTagList,
  StorageViewItem,
  StorageViewList,
  SubscriptionChargeCalendar,
  SubscriptionChargeCandidates,
  SubscriptionChargeRow,
  SmsTransactions,
  SubscriptionDetail,
  SubscriptionDuplicateGroups,
  SubscriptionList,
  SubscriptionMonthStatus,
  SubscriptionSummary,
  SystemUpdateStatus,
  TagList,
  TagSummary,
  HabitList,
  HabitPayeeForgotten,
  TransactionTagLinks,
  TaxJurisdictionList,
  TaxRateItem,
  TaxRateList,
  TaxReturnPreview,
  TaxReturnRecord,
  TaxRuleList,
  TelegramBotStatus,
  TelegramReportPage,
  TransactionAttachmentList,
  TransactionCandidates,
  ReimbursementCandidates,
  TransactionCommentEdit,
  TransactionGoalLink,
  TransactionList,
  TrialBalance,
  TwoFactorSetup,
  TwoFactorStatus,
  UnreadCount,
  UpcomingSubscriptionList,
  UserPermissions,
  UserSessionList,
  UserUpdateResponse,
  WalletBalanceDays,
  WalletCoverage,
  WalletItem,
  WalletList,
  WebhookEndpointList,
  WebhookSubscriptionList,
  WebsiteIconsStatus,
  WorkspaceActivity,
  WorkspaceDetail,
  WorkspaceList,
  WorkspaceOverview,
  WorkspaceSummary,
  WorkspaceTaxSettings,
  OfficialRatesCheck,
  TaxDeadlineList,
  TaxReassessment,
  TaxReserve,
  TaxReserveSettings,
  TaxYearReport,
  VatFilingSettings,
  VatStatusChange,
  AuditEventList,
  AuditEventPage,
  AuditRollbackResult,
  BackupImportPreview,
  BackupRestoreResult,
  BranchList,
  BusinessProfileLogo,
  CategoryUsageCounts,
  ChangelogSeen,
  CustomTableRowBatch,
  CustomTablesReport,
  CustomTablesReportDrillDown,
  DuplicatesMarked,
  EmailChangeRequested,
  FileCategoryUpdate,
  IntegrationConnection,
  InvitationAccepted,
  InvoiceCreated,
  MessageResult,
  PageHintsSeen,
  PayeeRecord,
  PlaceSuggestions,
  QuoteVote,
  ReceiptUploadResult,
  RevaluationResult,
  SetupProgress,
  StatementListPage,
  TransactionListPage,
  TransactionPayeeResult,
  TransactionsOverview,
  UploadedIcon,
  ViewPreferenceState,
  WelcomeTutorialSeen,
  WorkspaceFavorite,
  WorkspaceMemberLocale,
  XRechnungCheck,
  ItemImageList,
} from '../../src/contracts';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * Every response the frontend checks against a contract in development is
 * checked here against the real backend, with data in it, so a contract that
 * only matches empty answers does not pass.
 */

/**
 * The open-source build lists no deadlines; a paid edition plugs a source in.
 * One return due in three weeks, so the deadline contract is read with data in it.
 */
const deadlineSource: TaxDeadlineSource = {
  deadlinesFor: async (_workspace, _country, today) => {
    const due = new Date(Date.parse(`${today}T00:00:00Z`) + 21 * 86_400_000).toISOString();
    return [
      {
        kind: 'vat_return',
        periodStart: `${today.slice(0, 4)}-01-01`,
        periodEnd: `${today.slice(0, 4)}-03-31`,
        dueDate: due.slice(0, 10),
        daysLeft: 21,
        done: false,
        filedElsewhere: false,
        returnName: 'Example VAT return',
        basis: 'statute',
        checkedAt: today,
      },
    ];
  },
};

@Global()
@Module({
  providers: [{ provide: TAX_DEADLINE_SOURCE, useValue: deadlineSource }],
  exports: [TAX_DEADLINE_SOURCE],
})
class TestDeadlineSourceModule {}

describe('API contracts (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `contracts-${Date.now()}@example.com`;
  let owner: E2eAccount;

  const get = (url: string) =>
    request(app.getHttpServer())
      .get(url)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('x-workspace-id', owner.workspaceId)
      .expect(200);
  const matches = (schema: Schema.Top, body: unknown) =>
    Schema.decodeUnknownSync(schema as Schema.Codec<unknown, unknown>, {
      onExcessProperty: 'ignore',
    })(body);

  beforeAll(async () => {
    // Read once when the backups module starts: where a local backup run writes.
    process.env.BACKUP_LOCAL_ROOT ??= mkdtempSync(join(tmpdir(), 'seneca-contracts-backups-'));
    const moduleFixture: TestingModule = await e2eTestingModule({
      imports: [AppModule, TestDeadlineSourceModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);

    owner = await registerAccount(app, email, 'Contracts Owner');
    const categories = await get('/categories?type=expense');
    const today = new Date().toISOString().slice(0, 10);
    await request(app.getHttpServer())
      .post('/statements/manual-expense')
      .set('Authorization', `Bearer ${owner.token}`)
      .set('x-workspace-id', owner.workspaceId)
      .field('amount', '42.50')
      .field('currency', 'USD')
      .field('merchant', 'Contract Coffee')
      .field('categoryId', categories.body[0].id)
      .field('date', today)
      .expect(201);
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
    }
    await app.close();
  });

  describe('dashboard', () => {
    it('GET /dashboard', async () => {
      const res = await get('/dashboard?range=30d');
      matches(DashboardResponse, res.body);
      expect(res.body.recentTransactions.length).toBeGreaterThan(0);
    });

    it('GET /dashboard/trends', async () => {
      matches(DashboardTrendsResponse, (await get('/dashboard/trends?days=30')).body);
    });

    it('GET /dashboard/cash-flow', async () => {
      matches(DashboardMonthlyCashFlowResponse, (await get('/dashboard/cash-flow?range=12m')).body);
    });

    it('GET /dashboard/cash-flow/entries', async () => {
      const month = new Date().toISOString().slice(0, 7);
      const res = await get(`/dashboard/cash-flow/entries?month=${month}`);
      matches(DashboardCashFlowEntriesResponse, res.body);
      expect(res.body.entries).toContainEqual(
        expect.objectContaining({
          name: 'Contract Coffee',
          kind: 'expense',
          href: expect.stringMatching(/^\/(statements|storage)\//),
        }),
      );
    });

    it('GET /dashboard/commitments', async () => {
      matches(DashboardCommitmentsResponse, (await get('/dashboard/commitments?days=60')).body);
    });
  });

  describe('app shell', () => {
    it('GET /auth/me, without credentials or bookkeeping columns', async () => {
      const res = await get('/auth/me');
      matches(CurrentUser, res.body);
      for (const field of ['passwordHash', 'tokenVersion', 'twoFactorSecret', 'isActive']) {
        expect(res.body).not.toHaveProperty(field);
      }
    });

    it('GET /workspaces', async () => {
      const res = await get('/workspaces');
      matches(WorkspaceList, res.body);
      expect(res.body.length).toBeGreaterThan(0);
    });

    it('GET /workspaces/me', async () => {
      const res = await get('/workspaces/me');
      matches(WorkspaceOverview, res.body);
      expect(res.body.members.length).toBeGreaterThan(0);
    });

    it('GET /workspaces/:id', async () => {
      const res = await get(`/workspaces/${owner.workspaceId}`);
      matches(WorkspaceDetail, res.body);
      expect(res.body.members[0]).toHaveProperty('memberId');
    });

    it('GET /notifications and /notifications/unread-count', async () => {
      matches(NotificationList, (await get('/notifications')).body);
      matches(UnreadCount, (await get('/notifications/unread-count')).body);
    });

    it('GET /insights', async () => {
      matches(InsightList, (await get('/insights?limit=50&locale=en')).body);
    });

    it('GET /review-inbox/counts', async () => {
      const res = await get('/review-inbox/counts');
      matches(ReviewInboxCounts, res.body);
    });
  });

  describe('reference data', () => {
    it('GET /categories, with parents and children', async () => {
      const res = await get('/categories');
      matches(CategoryList, res.body);
      expect(res.body.length).toBeGreaterThan(0);
    });

    it('GET /categories/:id/summary, with the row booked in beforeAll', async () => {
      const categories = await get('/categories?type=expense');
      const res = await get(`/categories/${categories.body[0].id}/summary`);
      matches(CategorySummary, res.body);
      expect(res.body.thisMonth).toBe(42.5);
      expect(res.body.topPayees).toEqual([
        expect.objectContaining({ name: 'Contract Coffee', amount: 42.5, count: 1 }),
      ]);
    });

    it('POST, GET /habits, with the row booked in beforeAll marked', async () => {
      const send = (method: 'post' | 'put' | 'delete', url: string, body: object = {}) =>
        request(app.getHttpServer())
          [method](url)
          .set('Authorization', `Bearer ${owner.token}`)
          .set('x-workspace-id', owner.workspaceId)
          .send(body);
      const habit = await send('post', '/habits', {
        name: 'Contract Coffee Habit',
        icon: 'lucide:coffee',
      }).expect(201);
      matches(StorageTag, habit.body);
      const rows = await get('/transactions?limit=100');
      const coffee = rows.body.data.find(
        (row: { counterpartyName: string }) => row.counterpartyName === 'Contract Coffee',
      );
      await send('put', `/transactions/${coffee.id}/tags`, { tagIds: [habit.body.id] }).expect(
        200,
      );
      const month = String(coffee.transactionDate).slice(0, 7);
      const res = await get(`/habits?month=${month}`);
      matches(HabitList, res.body);
      expect(res.body).toEqual([
        expect.objectContaining({ id: habit.body.id, thisMonth: 42.5, icon: 'lucide:coffee' }),
      ]);
      expect(res.body[0].months).toHaveLength(12);
      const payeeId = res.body[0].payees[0].id;
      const forgotten = await send('delete', `/habits/${habit.body.id}/payees/${payeeId}`).expect(
        200,
      );
      matches(HabitPayeeForgotten, forgotten.body);
      expect(forgotten.body.transactionIds).toEqual([coffee.id]);
      await send('delete', `/habits/${habit.body.id}`).expect(200);
    });

    it('GET /tags/:id/summary, with the row booked in beforeAll tagged', async () => {
      const send = (method: 'post' | 'put', url: string, body: object) =>
        request(app.getHttpServer())
          [method](url)
          .set('Authorization', `Bearer ${owner.token}`)
          .set('x-workspace-id', owner.workspaceId)
          .send(body);
      const tag = await send('post', '/tags', { name: 'Contract Trip' }).expect(201);
      const rows = await get('/transactions?limit=100');
      const coffee = rows.body.data.find(
        (row: { counterpartyName: string }) => row.counterpartyName === 'Contract Coffee',
      );
      await send('put', `/transactions/${coffee.id}/tags`, { tagIds: [tag.body.id] }).expect(200);
      const res = await get(`/tags/${tag.body.id}/summary`);
      matches(TagSummary, res.body);
      expect(res.body).toMatchObject({ spent: 42.5, received: 0, direction: 'expense' });
      expect(res.body.months).toHaveLength(1);
      expect(res.body.categories).toHaveLength(1);
      expect(res.body.topPayees).toEqual([
        expect.objectContaining({ name: 'Contract Coffee', amount: 42.5, count: 1 }),
      ]);
      await request(app.getHttpServer())
        .delete(`/tags/${tag.body.id}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .expect(200);
    });

    it('GET /wallets', async () => {
      await request(app.getHttpServer())
        .post('/wallets')
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .send({
          name: 'Contract Wallet',
          currency: 'USD',
          initialBalance: 12.5,
          includeInNetWorth: false,
        })
        .expect(201);
      const card = await request(app.getHttpServer())
        .post('/wallets')
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .send({ name: 'Contract Wallet Card', type: 'credit_card', currency: 'USD', creditLimit: 5000 })
        .expect(201);
      matches(WalletItem, card.body);
      const res = await get('/wallets');
      matches(WalletList, res.body);
      expect(res.body[0].initialBalance).toBe('12.50');
      expect(res.body[0].includeInNetWorth).toBe(false);
      expect(res.body[0].creditLimit).toBeNull();
      expect(res.body.find((row: { name: string }) => row.name === 'Contract Wallet Card').creditLimit).toBe('5000.00');
    });

    it('GET /wallets/coverage, with a bank no account holds', async () => {
      const [{ id }] = await dataSource.query(
        `INSERT INTO statements (user_id, workspace_id, file_name, file_path, file_type, file_size, file_hash,
           bank_name, account_number, currency, statement_date_from, statement_date_to, total_transactions, status)
         VALUES ($1, $2, 'coverage.csv', '/dev/null', 'csv', 1, $3, 'other', 'DE00 0000 0000 0000 0007',
           'USD', '2026-01-01', '2026-01-31', 2, 'completed') RETURNING id`,
        [owner.userId, owner.workspaceId, `coverage-${Date.now()}`],
      );
      try {
        const res = await get('/wallets/coverage');
        matches(WalletCoverage, res.body);
        expect(res.body.rows).toContainEqual(
          expect.objectContaining({ kind: 'bank', accountTail: '0007', dataTo: '2026-01-31' }),
        );
      } finally {
        await dataSource.query('DELETE FROM statements WHERE id = $1', [id]);
      }
    });

    it('GET /wallets/balance-days', async () => {
      const res = await get(`/wallets/balance-days?month=${new Date().toISOString().slice(0, 7)}`);
      matches(WalletBalanceDays, res.body);
      expect(res.body.accounts.length).toBeGreaterThan(0);
      expect(res.body.days.length).toBeGreaterThanOrEqual(28);
    });
  });

  describe('budgets and goals', () => {
    const month = new Date().toISOString().slice(0, 7);
    let goalId: string;
    let followingGoalId: string;

    beforeAll(async () => {
      const post = (url: string, body: object) =>
        request(app.getHttpServer())
          .post(url)
          .set('Authorization', `Bearer ${owner.token}`)
          .set('x-workspace-id', owner.workspaceId)
          .send(body)
          .expect(201);
      const goal = await post('/goals', { name: 'Move', targetAmount: 1000, currency: 'USD' });
      goalId = goal.body.id;
      await post(`/goals/${goalId}/contributions`, { amount: 100 });
      // A goal whose progress is an account's balance, so `account` is exercised with data.
      const savings = await post('/wallets', {
        name: 'Goal Savings',
        type: 'savings',
        currency: 'USD',
        initialBalance: 640,
      });
      const following = await post('/goals', {
        name: 'Follows savings',
        targetAmount: 2000,
        currency: 'USD',
        walletId: savings.body.id,
      });
      matches(GoalWithProgress, following.body);
      followingGoalId = following.body.id;
      const categories = await get('/categories?type=expense');
      await post('/budgets', {
        name: 'Food for the move',
        categoryId: categories.body[0].id,
        limitAmount: 250.5,
        periodType: 'monthly',
        currency: 'USD',
        goalId,
      });
    });

    it("GET /dashboard counts the budget's category spending as budgeted", async () => {
      const res = await get('/dashboard?range=month');
      matches(DashboardResponse, res.body);
      expect(
        res.body.cashFlow.some((point: { budgeted: number }) => point.budgeted > 0),
      ).toBe(true);
    });

    it('GET /budgets', async () => {
      const res = await get('/budgets');
      matches(BudgetList, res.body);
      expect(res.body[0].limitAmount).toBe('250.50');
      // The monthly budget's own period, which the card counts the days left in.
      const now = new Date();
      const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
      const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      expect(res.body[0].periodStart).toBe(`${monthKey}-01`);
      expect(res.body[0].periodEnd).toBe(`${monthKey}-${lastDay}`);
    });

    it('GET /budgets/left-to-spend', async () => {
      const res = await get(`/budgets/left-to-spend?month=${month}`);
      matches(LeftToSpend, res.body);
      expect(res.body).toMatchObject({ month, currency: 'USD', budgeted: true, allowed: 250.5 });
    });

    it('GET /goals and /goals?month=', async () => {
      const list = (await get('/goals')).body;
      matches(GoalList, list);
      expect(list.find((goal: { id: string }) => goal.id === followingGoalId)).toMatchObject({
        currentAmount: 640,
        account: { name: 'Goal Savings', currency: 'USD', balance: 640, status: 'following' },
      });
      const following = await get(`/goals/${followingGoalId}`);
      matches(GoalDetail, following.body);
      expect(following.body.account).toMatchObject({ status: 'following' });
      matches(GoalPlanResponse, (await get(`/goals/${followingGoalId}/plan`)).body);
      const monthly = await get(`/goals?month=${month}`);
      matches(MonthGoalList, monthly.body);
      expect(monthly.body.length).toBeGreaterThan(0);
    });

    it('GET /goals/:id/flow and /plan', async () => {
      matches(GoalFlowResponse, (await get(`/goals/${goalId}/flow?month=${month}`)).body);
      matches(GoalPlanResponse, (await get(`/goals/${goalId}/plan`)).body);
    });

    it('GET /goals/:id/purchase-candidates', async () => {
      matches(GoalPurchaseCandidates, (await get(`/goals/${goalId}/purchase-candidates`)).body);
    });

    it('PUT/GET /transactions/:id/goal takes an expense out of the goal', async () => {
      const files = await get('/storage/files');
      const rows = await get(`/transactions?statement_id=${files.body[0].id}`);
      const transactionId = rows.body.data[0].id;
      const put = (goal: string | null) =>
        request(app.getHttpServer())
          .put(`/transactions/${transactionId}/goal`)
          .set('Authorization', `Bearer ${owner.token}`)
          .set('x-workspace-id', owner.workspaceId)
          .send({ goalId: goal })
          .expect(200);

      const item = await request(app.getHttpServer())
        .post(`/goals/${goalId}/items`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .send({ name: 'Moving boxes', estimatedAmount: 50 })
        .expect(201);
      const itemId = item.body.items[0].id;

      const linked = await request(app.getHttpServer())
        .put(`/transactions/${transactionId}/goal`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .send({ goalId, goalItemId: itemId })
        .expect(200);
      matches(TransactionGoalLink, linked.body);
      expect(linked.body).toEqual({
        goal: expect.objectContaining({ id: goalId }),
        amount: -42.5,
        itemId,
      });
      expect((await get(`/goals/${goalId}/items`)).body.items[0]).toEqual(
        expect.objectContaining({ status: 'paid', actualAmount: 42.5 }),
      );
      matches(TransactionGoalLink, (await get(`/transactions/${transactionId}/goal`)).body);

      const detail = await get(`/goals/${goalId}`);
      matches(GoalDetail, detail.body);
      expect(detail.body.currentAmount).toBe(57.5);
      expect(detail.body.contributions).toContainEqual(
        expect.objectContaining({
          amount: -42.5,
          transaction: expect.objectContaining({ id: transactionId, counterpartyName: 'Contract Coffee' }),
        }),
      );

      expect((await put(null)).body).toEqual({ goal: null, amount: null, itemId: null });
      expect((await get(`/goals/${goalId}`)).body.currentAmount).toBe(100);
      expect((await get(`/goals/${goalId}/items`)).body.items[0]).toEqual(
        expect.objectContaining({ status: 'planned', actualAmount: null }),
      );
    });
  });

  describe('wealth', () => {
    const post = (url: string, body: object) =>
      request(app.getHttpServer())
        .post(url)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .send(body)
        .expect(201);

    beforeAll(async () => {
      // Prices in the workspace currency, so nothing has to be fetched or converted.
      const { currency } = (await get('/reports/balance/sheet')).body;
      const account = await post('/investments/accounts', { name: 'Broker', kind: 'investment' });
      await post(`/investments/accounts/${account.body.id}/holdings`, {
        symbol: 'VWCE',
        name: 'All-World',
        assetClass: 'etf',
        quantity: 3,
        price: 100,
        priceCurrency: currency,
      });
      await post('/metals/lots', {
        metal: 'XAU',
        name: 'Krugerrand',
        quantity: 1,
        unitWeight: 1,
        weightUnit: 'ozt',
        purity: 0.9167,
        acquiredOn: '2025-01-15',
        costTotal: 2500,
        costCurrency: currency,
        price: 2600,
        priceCurrency: currency,
      });
      await post('/crypto/holdings', { asset: 'BTC', amount: '0.5', costPerUnit: 100 });
    }, 60_000);

    it('GET /investments', async () => {
      const res = await get('/investments');
      matches(InvestmentAccountList, res.body);
      expect(res.body[0].holdings[0].pricedAt).toEqual(expect.any(String));
    });

    it('GET /metals and /metals/receipt-options', async () => {
      const res = await get('/metals');
      matches(MetalsSummary, res.body);
      expect(res.body.lots).toHaveLength(1);
      expect(res.body.byMetal[0].pricedAt).toEqual(expect.any(String));
      matches(MetalReceiptList, (await get('/metals/receipt-options')).body);
    });

    it('GET /reports/net-worth', async () => {
      const res = await get('/reports/net-worth?range=30d');
      matches(NetWorthResponse, res.body);
      expect(res.body.assetLines.length).toBeGreaterThan(0);
      // The wallet made under reference data is set not to count.
      expect(res.body.accountsLeftOut).toBe(1);
    });

    it('GET /reports/balance/sheet', async () => {
      const res = await get('/reports/balance/sheet');
      matches(BalanceSheetResponse, res.body);
      expect(res.body.assets.sections.length).toBeGreaterThan(0);
    });

    it('GET /investments/returns', async () => {
      const res = await get('/investments/returns?range=1y');
      matches(ReturnsResponse, res.body);
      expect(res.body.sources.length).toBeGreaterThan(0);
    });

    it('GET, POST and DELETE /reports/balance/accounts/:id/history', async () => {
      const [account] = (await get('/investments')).body;
      const url = `/reports/balance/accounts/${account.id}/history`;
      const imported = await request(app.getHttpServer())
        .post(url)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .attach('file', Buffer.from('date,amount\n2025-06-01,250\n'), 'history.csv')
        .expect(201);
      matches(BalanceHistoryImported, imported.body);
      const history = await get(url);
      matches(BalanceAccountHistory, history.body);
      expect(history.body.length).toBeGreaterThan(1);
      const deleted = await request(app.getHttpServer())
        .delete(`${url}/2025-06-01`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .expect(200);
      matches(BalanceHistoryPointDeleted, deleted.body);
      expect(deleted.body.deleted).toBe(true);
    });

    it('GET /crypto/*', async () => {
      const wallets = await get('/crypto/wallets');
      matches(CryptoWalletList, wallets.body);
      expect(wallets.body[0].balances[0].asset).toBe('BTC');
      matches(CryptoSummary, (await get('/crypto/summary')).body);
      const month = new Date().toISOString().slice(0, 7);
      matches(CryptoSummary, (await get(`/crypto/summary?month=${month}`)).body);
      // A synced transfer to an address, then that address named.
      const address = '0x00000000000000000000000000000000c0ffee01';
      const [transfer] = await dataSource.query(
        `INSERT INTO transactions (workspace_id, crypto_wallet_id, crypto_asset, crypto_amount,
           transaction_date, counterparty_name, counterparty_account, counterparty_bank,
           payment_purpose, amount, debit, currency, transaction_type, payee_key, is_verified)
         VALUES ($1, $2, 'ETH', '0.1', now(), '0x0000…ee01', $3, 'Ethereum', 'Sent 0.1 ETH',
           10, 10, 'USD', 'expense', $4, true)
         RETURNING id`,
        [owner.workspaceId, wallets.body[0].id, address, `crypto:ethereum:${address}`],
      );
      const named = await request(app.getHttpServer())
        .put(`/crypto/transactions/${transfer.id}/address-name`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .send({ name: 'Cold Storage' })
        .expect(200);
      matches(CryptoAddressNamed, named.body);
      // Every transfer to it counted as spending: what the switch asks, then does.
      const rule = await get(`/payees/${named.body.payeeId}/counts-as-flow`);
      matches(PayeeFlowRule, rule.body);
      expect(rule.body).toEqual({ countsAsFlow: false, isAddress: true, willChange: 1 });
      const counted = await request(app.getHttpServer())
        .put(`/payees/${named.body.payeeId}/counts-as-flow`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .send({ countsAsFlow: true })
        .expect(200);
      matches(PayeeChangeResult, counted.body);
      expect(counted.body).toEqual({ updated: 1 });
      const transfers = (await get('/crypto/transactions')).body;
      matches(CryptoTransactionList, transfers);
      expect(transfers.find((row: { id: string }) => row.id === transfer.id)).toMatchObject({
        counterparty: address,
        addressName: 'Cold Storage',
      });
      matches(CryptoHistory, (await get('/crypto/history')).body);
      matches(CryptoGains, (await get('/crypto/gains?year=2026')).body);
      matches(CryptoNetworkList, (await get('/crypto/networks')).body);

      // A coin outside the built-in list: CoinGecko answers from a stub, with two ZZQs.
      const coin = (id: string, name: string) => ({ id, symbol: 'zzq', name });
      const gecko = (url: URL): unknown => {
        if (url.pathname.endsWith('/coins/markets')) {
          return [
            { ...coin('zzq-coin-one', 'Zzq One'), market_cap_rank: 120, current_price: 3 },
            { ...coin('zzq-coin-two', 'Zzq Two'), market_cap_rank: 200, current_price: 4 },
            // One QQZ: matched by the import itself, and named in its answer.
            { id: 'qqz-coin', symbol: 'qqz', name: 'Qqz', market_cap_rank: 90, current_price: 2 },
          ];
        }
        if (url.pathname.endsWith('/search')) {
          // A name search finds a coin whatever its ticker: how a renamed coin is found.
          return url.searchParams.get('query') === 'zzq renamed'
            ? { coins: [{ id: 'zzq-renamed', symbol: 'zqr', name: 'Zzq Renamed' }] }
            : { coins: [] };
        }
        if (url.pathname.endsWith('/simple/price')) return { 'qqz-coin': { usd: 2 } };
        if (url.pathname.endsWith('/market_chart/range')) {
          return { prices: [2, 1, 0].map(days => [Date.now() - days * 86_400_000, 4]) };
        }
        return coin('zzq-coin-two', 'Zzq Two');
      };
      const realFetch = globalThis.fetch;
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = new URL(String(input instanceof Request ? input.url : input));
        if (url.hostname !== 'api.coingecko.com') return realFetch(input, init);
        return new Response(JSON.stringify(gecko(url)), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      });
      try {
        const search = await get('/crypto/coins/search?ticker=zzq');
        matches(CryptoCoinSearchResult, search.body);
        expect(search.body.candidates.map((c: { id: string }) => c.id)).toEqual([
          'zzq-coin-one',
          'zzq-coin-two',
        ]);
        const byName = await get('/crypto/coins/search?ticker=zzq&name=zzq%20renamed');
        matches(CryptoCoinSearchResult, byName.body);
        expect(byName.body.candidates).toMatchObject([{ id: 'zzq-renamed', symbol: 'ZQR' }]);
        const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
        const imported = await request(app.getHttpServer())
          .post('/crypto/import')
          .set('Authorization', `Bearer ${owner.token}`)
          .set('x-workspace-id', owner.workspaceId)
          .attach(
            'file',
            Buffer.from(
              [
                'User_ID,UTC_Time,Account,Operation,Coin,Change,Remark',
                `1,${yesterday} 09:00:00,Spot,Deposit,ZZQ,5,`,
                `1,${yesterday} 10:00:00,Spot,Airdrop,ZZQ,1,`,
                `1,${yesterday} 11:00:00,Spot,Deposit,QQZ,3,`,
              ].join('\n'),
            ),
            { filename: 'binance.csv', contentType: 'text/csv' },
          )
          .expect(201);
        matches(ExchangeImportResult, imported.body);
        expect(imported.body).toMatchObject({
          imported: 1,
          unknownCoins: ['ZZQ'],
          matchedCoins: [{ ticker: 'QQZ', coingeckoId: 'qqz-coin', name: 'Qqz' }],
        });
        // Before the choice: ZZQ asks, its airdrop leaves income unknown and named, QQZ has its id.
        const waiting = (await get('/crypto/summary')).body;
        matches(CryptoSummary, waiting);
        expect(waiting.unpriced).toContainEqual({ asset: 'ZZQ', amount: '6', needsCoin: true });
        expect(waiting).toMatchObject({
          income: null,
          flowsWaiting: { income: [{ asset: 'ZZQ', waitsFor: 'coin' }], expense: [] },
          awaitingCoin: ['ZZQ'],
        });
        expect(
          waiting.holdings.find((h: { asset: string }) => h.asset === 'QQZ')?.coinId,
        ).toBe('qqz-coin');
        const chosen = await request(app.getHttpServer())
          .put('/crypto/coins/ZZQ')
          .set('Authorization', `Bearer ${owner.token}`)
          .set('x-workspace-id', owner.workspaceId)
          .send({ coingeckoId: 'zzq-coin-two' })
          .expect(200);
        matches(CryptoCoinChoice, chosen.body);
        expect(chosen.body).toEqual({
          ticker: 'ZZQ',
          coingeckoId: 'zzq-coin-two',
          name: 'Zzq Two',
          booked: 2,
        });
        // After the choice nothing waits for it any more.
        const after = (await get('/crypto/summary')).body;
        expect(after).not.toHaveProperty('awaitingCoin');
        expect(after).not.toHaveProperty('flowsWaiting');
        // Its card: the chosen coin by its CoinGecko name, where it is held, a year of prices.
        const card = (await get('/crypto/holdings/zzq')).body;
        matches(CryptoCoinDetail, card);
        expect(card).toMatchObject({ asset: 'ZZQ', coinId: 'zzq-coin-two', name: 'Zzq Two' });
        expect(card.places.length).toBeGreaterThan(0);
        expect(card.history.points.some((point: { price: number | null }) => point.price !== null)).toBe(true);
        const ofCoin = (await get('/crypto/transactions?asset=zzq')).body;
        matches(CryptoTransactionList, ofCoin);
        expect(ofCoin.length).toBeGreaterThan(0);
        expect(ofCoin.every((item: { asset: string }) => item.asset === 'ZZQ')).toBe(true);
        matches(CryptoCoinDetail, (await get('/crypto/holdings/BTC')).body);
      } finally {
        fetchSpy.mockRestore();
      }
    }, 120_000);
  });

  describe('subscriptions', () => {
    beforeAll(async () => {
      const send = (method: 'post' | 'patch', url: string, body: object) =>
        request(app.getHttpServer())
          [method](url)
          .set('Authorization', `Bearer ${owner.token}`)
          .set('x-workspace-id', owner.workspaceId)
          .send(body);
      const next = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
      const categories = await get('/categories?type=expense');
      const created = await send('post', '/subscriptions', {
        vendorName: 'Netflix',
        amount: 12.99,
        frequency: 'monthly',
        currency: 'USD',
        categoryId: categories.body[0].id,
        nextChargeDate: next,
      }).expect(201);
      // The same service on two plans is what /duplicates reports.
      await send('post', '/subscriptions', {
        vendorName: 'Netflix',
        amount: 15.49,
        frequency: 'annual',
        currency: 'USD',
        nextChargeDate: next,
      }).expect(201);
      const me = await get('/auth/me');
      await send('patch', `/subscriptions/${created.body.id}/owner`, { ownerId: me.body.id }).expect(
        200,
      );
    });

    it('GET /subscriptions, money as decimal strings', async () => {
      const res = await get('/subscriptions');
      matches(SubscriptionList, res.body);
      expect(res.body.map((row: { amount: string }) => row.amount).sort()).toEqual([
        '12.99',
        '15.49',
      ]);
    });

    it('GET /subscriptions/summary, /charge-calendar and /duplicates', async () => {
      matches(SubscriptionSummary, (await get('/subscriptions/summary')).body);
      const calendar = await get('/subscriptions/charge-calendar?months=6');
      matches(SubscriptionChargeCalendar, calendar.body);
      expect(calendar.body.rows.length).toBeGreaterThan(0);
      const duplicates = await get('/subscriptions/duplicates');
      matches(SubscriptionDuplicateGroups, duplicates.body);
      expect(duplicates.body).toHaveLength(1);
    });

    it('GET /subscriptions/month-status', async () => {
      const status = await get('/subscriptions/month-status');
      matches(SubscriptionMonthStatus, status.body);
      // A monthly charge lands in every month, paid or still to come.
      expect(status.body.paidCount + status.body.unpaidCount).toBeGreaterThan(0);
      expect(status.body.items.length).toBeGreaterThan(0);
      // A month that is over is what was charged in it: nothing is left to come.
      const now = new Date();
      const last = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const lastMonth = `${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, '0')}`;
      const past = await get(`/subscriptions/month-status?month=${lastMonth}`);
      matches(SubscriptionMonthStatus, past.body);
      expect(past.body.month).toBe(lastMonth);
      expect(past.body.unpaidCount).toBe(0);
    });

    it('GET /subscriptions/upcoming', async () => {
      const upcoming = await get('/subscriptions/upcoming?days=30');
      matches(UpcomingSubscriptionList, upcoming.body);
      expect(upcoming.body).toHaveLength(2);
    });

    it('records a payment by hand, links it to a bank row, then removes it', async () => {
      const send = (method: 'post' | 'patch' | 'delete', url: string, body: object = {}) =>
        request(app.getHttpServer())
          [method](url)
          .set('Authorization', `Bearer ${owner.token}`)
          .set('x-workspace-id', owner.workspaceId)
          .send(body);
      const today = new Date().toISOString().slice(0, 10);
      const monthly = (await get('/subscriptions')).body.find(
        (row: { amount: string }) => row.amount === '12.99',
      );

      const recorded = await send('post', `/subscriptions/${monthly.id}/charges`, {
        chargeDate: today,
      }).expect(201);
      matches(SubscriptionChargeRow, recorded.body);
      expect(recorded.body).toEqual(
        expect.objectContaining({ transactionId: null, amount: '12.99', chargeDate: today }),
      );

      const candidates = await get('/subscriptions/charge-candidates?vendorName=Contract%20Coffee');
      matches(SubscriptionChargeCandidates, candidates.body);
      const coffee = candidates.body.find(
        (row: { counterpartyName: string }) => row.counterpartyName === 'Contract Coffee',
      );
      expect(coffee).toEqual(expect.objectContaining({ amount: 42.5, matchesVendor: true }));

      const linked = await send('patch', `/subscriptions/${monthly.id}/charges/${recorded.body.id}`, {
        transactionId: coffee.transactionId,
      }).expect(200);
      matches(SubscriptionChargeRow, linked.body);
      expect(linked.body).toEqual(
        expect.objectContaining({ id: recorded.body.id, transactionId: coffee.transactionId, amount: '42.50' }),
      );
      // A row that is a payment is no longer offered.
      const after = await get('/subscriptions/charge-candidates?vendorName=Contract%20Coffee');
      expect(after.body.map((row: { transactionId: string }) => row.transactionId)).not.toContain(
        coffee.transactionId,
      );
      const detail = await get(`/subscriptions/${monthly.id}`);
      matches(SubscriptionDetail, detail.body);
      expect(detail.body.charges).toEqual([expect.objectContaining({ id: recorded.body.id })]);
      const status = await get('/subscriptions/month-status');
      matches(SubscriptionMonthStatus, status.body);
      expect(status.body.items).toContainEqual(
        expect.objectContaining({ subscriptionId: monthly.id, paid: true }),
      );

      // Removing the payment keeps the bank row, which is then free again.
      await send('delete', `/subscriptions/${monthly.id}/charges/${recorded.body.id}`).expect(200);
      expect((await get(`/subscriptions/${monthly.id}`)).body.charges).toEqual([]);
      const freed = await get('/subscriptions/charge-candidates?vendorName=Contract%20Coffee');
      expect(freed.body.map((row: { transactionId: string }) => row.transactionId)).toContain(
        coffee.transactionId,
      );
    });

    it("links a payee's new rows to the subscription a person linked one of its rows to", async () => {
      const send = (method: 'post' | 'delete', url: string, body: object = {}) =>
        request(app.getHttpServer())
          [method](url)
          .set('Authorization', `Bearer ${owner.token}`)
          .set('x-workspace-id', owner.workspaceId)
          .send(body);
      const merchant = 'Contract Coffee';
      const today = new Date().toISOString().slice(0, 10);
      const categories = await get('/categories?type=expense');
      const addExpense = async (amount: string): Promise<string> => {
        const created = await request(app.getHttpServer())
          .post('/statements/manual-expense')
          .set('Authorization', `Bearer ${owner.token}`)
          .set('x-workspace-id', owner.workspaceId)
          .field('amount', amount)
          .field('currency', 'USD')
          .field('merchant', merchant)
          .field('categoryId', categories.body[0].id)
          .field('date', today)
          .expect(201);
        return created.body.id;
      };
      const detailOf = async (id: string) => {
        const detail = await get(`/subscriptions/${id}`);
        matches(SubscriptionDetail, detail.body);
        return detail.body;
      };
      const subscriptions = (await get('/subscriptions')).body;
      const monthly = subscriptions.find((row: { amount: string }) => row.amount === '12.99');
      const annual = subscriptions.find((row: { amount: string }) => row.amount === '15.49');
      const coffee = (await get('/subscriptions/charge-candidates?vendorName=Contract%20Coffee')).body.find(
        (row: { counterpartyName: string }) => row.counterpartyName === merchant,
      );
      const statementIds: string[] = [];

      try {
        // A person links a bank row: the subscription learns its payee.
        const linked = await send('post', `/subscriptions/${monthly.id}/charges`, {
          transactionId: coffee.transactionId,
        }).expect(201);
        expect((await detailOf(monthly.id)).autoLinkPayees).toEqual([
          { payeeId: expect.any(String), name: merchant, shared: false },
        ]);

        // A new row of that payee becomes a payment by itself.
        statementIds.push(await addExpense('13.10'));
        const withAuto = await detailOf(monthly.id);
        const auto = withAuto.charges.find(
          (charge: { transactionId: string | null }) => charge.transactionId !== coffee.transactionId,
        );
        expect(withAuto.charges).toHaveLength(2);
        expect(auto).toEqual(
          expect.objectContaining({ amount: '13.10', chargeDate: today, matchStatus: 'matched' }),
        );
        expect(withAuto.subscription.lastChargeDate).toBe(today);

        // Removing one payment keeps the rule while another row of the payee is a payment.
        await send('delete', `/subscriptions/${monthly.id}/charges/${auto.id}`).expect(200);
        expect((await detailOf(monthly.id)).autoLinkPayees).toHaveLength(1);

        // A second subscription with the same payee: both say so, and neither takes new rows.
        await send('post', `/subscriptions/${annual.id}/charges`, {
          transactionId: auto.transactionId,
        }).expect(201);
        expect((await detailOf(monthly.id)).autoLinkPayees).toEqual([
          expect.objectContaining({ name: merchant, shared: true }),
        ]);
        statementIds.push(await addExpense('13.20'));
        expect((await detailOf(monthly.id)).charges).toHaveLength(1);
        expect((await detailOf(annual.id)).charges).toHaveLength(1);

        // Removing the last payment of the payee forgets the rule.
        await send('delete', `/subscriptions/${monthly.id}/charges/${linked.body.id}`).expect(200);
        expect((await detailOf(monthly.id)).autoLinkPayees).toEqual([]);
        const annualCharge = (await detailOf(annual.id)).charges[0];
        await send('delete', `/subscriptions/${annual.id}/charges/${annualCharge.id}`).expect(200);
        expect((await detailOf(annual.id)).autoLinkPayees).toEqual([]);
      } finally {
        // The added rows would change what later tests count.
        await dataSource.query('DELETE FROM transactions WHERE statement_id = ANY($1)', [statementIds]);
        await dataSource.query('DELETE FROM statements WHERE id = ANY($1)', [statementIds]);
      }
    });

    it("pays a subscription from a budget: reserved in the budget, its row takes the budget's category", async () => {
      const send = (method: 'post' | 'put' | 'delete', url: string, body: object = {}) =>
        request(app.getHttpServer())
          [method](url)
          .set('Authorization', `Bearer ${owner.token}`)
          .set('x-workspace-id', owner.workspaceId)
          .send(body);
      const vendorName = 'ACME Music';
      const budgetName = 'Fun money';
      const today = new Date().toISOString().slice(0, 10);
      const categories = (await get('/categories?type=expense')).body;
      const [rowCategory, budgetCategory] = [categories[0].id, categories[1].id];
      const budget = await send('post', '/budgets', {
        name: budgetName,
        categoryId: budgetCategory,
        limitAmount: 80,
        periodType: 'monthly',
        currency: 'USD',
      }).expect(201);
      let subscriptionId: string | undefined;
      const statementIds: string[] = [];
      // Two rows of one amount on one day would be a duplicate.
      const addExpense = async (amount: string): Promise<string> => {
        const expense = await request(app.getHttpServer())
          .post('/statements/manual-expense')
          .set('Authorization', `Bearer ${owner.token}`)
          .set('x-workspace-id', owner.workspaceId)
          .field('amount', amount)
          .field('currency', 'USD')
          .field('merchant', vendorName)
          .field('categoryId', rowCategory)
          .field('date', today)
          .expect(201);
        statementIds.push(expense.body.id);
        const [row] = await dataSource.query(
          'SELECT id FROM transactions WHERE statement_id = $1 AND workspace_id = $2',
          [expense.body.id, owner.workspaceId],
        );
        return row.id;
      };
      const categoryOf = async (id: string) =>
        (
          await dataSource.query(
            'SELECT category_id, category_source, category_reason FROM transactions WHERE id = $1',
            [id],
          )
        )[0];
      const inBudget = { category_id: budgetCategory, category_source: 'rule', category_reason: budgetName };

      try {
        const created = await send('post', '/subscriptions', {
          vendorName,
          amount: 4.5,
          frequency: 'weekly',
          currency: 'USD',
          nextChargeDate: today,
          budgetId: budget.body.id,
        }).expect(201);
        subscriptionId = created.body.id;
        expect(created.body.budgetId).toBe(budget.body.id);
        const listed = (await get('/subscriptions')).body;
        matches(SubscriptionList, listed);
        expect(listed).toContainEqual(
          expect.objectContaining({ id: subscriptionId, budgetId: budget.body.id }),
        );

        // Today's charge and the weekly ones after it, to the end of the month.
        const budgets = await get('/budgets');
        matches(BudgetList, budgets.body);
        const listedBudget = budgets.body.find((row: { id: string }) => row.id === budget.body.id);
        expect(listedBudget.subscriptionReserve.items).toEqual([
          { subscriptionId, vendorName, amount: expect.any(Number) },
        ]);
        expect(listedBudget.subscriptionReserve.amount).toBeGreaterThanOrEqual(4.5);
        expect(listedBudget.subscriptionReserve.amount % 4.5).toBeCloseTo(0);
        const single = await get(`/budgets/${budget.body.id}`);
        matches(BudgetItem, single.body);
        expect(single.body.subscriptionReserve).toEqual(listedBudget.subscriptionReserve);

        // A bank row the importer categorised becomes a payment: it moves to the budget.
        const rowId = await addExpense('4.50');
        await dataSource.query(`UPDATE transactions SET category_source = 'keyword' WHERE id = $1`, [
          rowId,
        ]);
        const recorded = await send('post', `/subscriptions/${subscriptionId}/charges`, {
          transactionId: rowId,
        }).expect(201);
        matches(SubscriptionChargeRow, recorded.body);
        expect(await categoryOf(rowId)).toEqual(inBudget);

        // The payee's next rows are linked on insert. One the importer categorised moves to
        // the budget in the same database transaction; one whose category a person picked stays.
        const importedId = await dataSource.transaction(async manager => {
          const saved = await manager.getRepository(Transaction).save(
            manager.getRepository(Transaction).create({
              workspaceId: owner.workspaceId,
              statementId: statementIds[0],
              transactionDate: today as unknown as Date,
              counterpartyName: vendorName,
              paymentPurpose: vendorName,
              debit: 4.55,
              amount: 4.55,
              currency: 'USD',
              transactionType: TransactionType.EXPENSE,
              categoryId: rowCategory,
              categorySource: TransactionCategorySource.KEYWORD,
            }),
          );
          return saved.id;
        });
        const pickedId = await addExpense('4.60');
        const linkedCharges = (await get(`/subscriptions/${subscriptionId}`)).body.charges;
        expect(linkedCharges).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ transactionId: importedId }),
            expect.objectContaining({ transactionId: pickedId }),
          ]),
        );
        expect(await categoryOf(importedId)).toEqual(inBudget);
        expect(await categoryOf(pickedId)).toEqual(
          expect.objectContaining({ category_id: rowCategory, category_source: 'manual' }),
        );

        // Unlinking keeps the row where it is.
        const unlinked = await send('put', `/subscriptions/${subscriptionId}`, {
          budgetId: null,
        }).expect(200);
        expect(unlinked.body.budgetId).toBeNull();
        const detail = await get(`/subscriptions/${subscriptionId}`);
        matches(SubscriptionDetail, detail.body);
        expect(detail.body.subscription.budgetId).toBeNull();
        expect(await categoryOf(rowId)).toEqual(inBudget);
      } finally {
        // Later tests count the subscriptions, budgets and rows.
        if (subscriptionId) await send('delete', `/subscriptions/${subscriptionId}`).expect(200);
        await send('delete', `/budgets/${budget.body.id}`).expect(200);
        await dataSource.query('DELETE FROM transactions WHERE statement_id = ANY($1)', [statementIds]);
        await dataSource.query('DELETE FROM statements WHERE id = ANY($1)', [statementIds]);
      }
    });
  });

  describe('review inbox and payees', () => {
    beforeAll(async () => {
      // The queue holds the rows nobody has confirmed yet.
      await dataSource.query('UPDATE transactions SET is_verified = false WHERE workspace_id = $1', [
        owner.workspaceId,
      ]);
    });

    it('GET /review-inbox, every kind', async () => {
      for (const kind of ['transaction', 'receipt', 'duplicate', 'subscription']) {
        const res = await get(`/review-inbox?kind=${kind}&reviewer=anyone`);
        matches(ReviewInboxPage, res.body);
      }
      const transactions = await get('/review-inbox?kind=transaction&reviewer=anyone');
      expect(transactions.body.items.length).toBeGreaterThan(0);
    });

    it('GET /review-inbox/statements', async () => {
      matches(ReviewInboxByStatement, (await get('/review-inbox/statements')).body);
    });

    it('GET /payees, /payees/:id and /payees/:id/pending-review', async () => {
      const res = await get('/payees');
      matches(PayeesPage, res.body);
      expect(res.body.data.length).toBeGreaterThan(0);
      matches(Payee, (await get(`/payees/${res.body.data[0].id}`)).body);
      matches(PayeePendingReview, (await get(`/payees/${res.body.data[0].id}/pending-review`)).body);
    });
  });

  describe('categorization rules', () => {
    const send = (method: 'post' | 'put' | 'delete', url: string, body?: object) => {
      const req = request(app.getHttpServer())
        [method](url)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId);
      return body ? req.send(body) : req;
    };

    it('POST /classification/transaction/:id answers the re-filed row', async () => {
      // A row of its own: re-filing it must not move rows the later tests count on.
      const categories = await get('/categories?type=expense');
      const expense = await request(app.getHttpServer())
        .post('/statements/manual-expense')
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .field('amount', '7.25')
        .field('currency', 'USD')
        .field('merchant', 'Reclassify Kiosk')
        .field('categoryId', categories.body[0].id)
        .field('date', '2026-02-03')
        .expect(201);
      const [{ id: transactionId }] = await dataSource.query(
        'SELECT id FROM transactions WHERE statement_id = $1 AND workspace_id = $2',
        [expense.body.id, owner.workspaceId],
      );
      // A row the rules may re-file: a hand-picked category is kept as it is.
      await dataSource.query(`UPDATE transactions SET category_source = 'keyword' WHERE id = $1`, [
        transactionId,
      ]);

      await send('post', `/classification/transaction/${transactionId}`).expect(200);
      // The second run changes nothing, so save() leaves undefined keys on the row it answered.
      const classified = await send('post', `/classification/transaction/${transactionId}`).expect(200);

      matches(ClassifiedTransaction, classified.body);
      expect(classified.body).toMatchObject({ id: transactionId, branchId: null });
      await dataSource.query('DELETE FROM transactions WHERE statement_id = $1', [expense.body.id]);
      await dataSource.query('DELETE FROM statements WHERE id = $1', [expense.body.id]);
    });

    it('POST, GET, PUT /categorization-rules, /test and /:id/apply', async () => {
      const categories = await get('/categories?type=expense');
      const conditions = [
        { field: 'counterparty_name', operator: 'contains', value: 'contract coffee' },
      ];
      const created = await send('post', '/categorization-rules', {
        name: 'Coffee rule',
        conditions,
        result: { categoryId: categories.body[1].id },
      });
      try {
        expect(created.status).toBe(201);
        matches(CategorizationRuleContract, created.body);

        const list = await get('/categorization-rules');
        matches(CategorizationRuleList, list.body);
        expect(list.body.data).toHaveLength(1);
        matches(CategorizationRuleContract, (await get(`/categorization-rules/${created.body.id}`)).body);

        const preview = await send('post', '/categorization-rules/test', { conditions }).expect(200);
        matches(CategorizationRuleTestResult, preview.body);
        expect(preview.body.matches.length).toBeGreaterThan(0);

        const renamed = await send('put', `/categorization-rules/${created.body.id}`, {
          name: 'Coffee is a treat',
        }).expect(200);
        matches(CategorizationRuleContract, renamed.body);

        const applied = await send('post', `/categorization-rules/${created.body.id}/apply`).expect(200);
        matches(CategorizationRuleApplyResult, applied.body);
        expect(applied.body.applied + applied.body.skippedManual).toBe(
          preview.body.matchedTransactions,
        );
      } finally {
        // Later tests import rows a live rule would file.
        if (created.body.id) {
          await send('delete', `/categorization-rules/${created.body.id}`).expect(204);
        }
      }
    });

    it('rules on direction and account that tag, in an order, and the preview of the one below', async () => {
      const categories = await get('/categories?type=expense');
      const wallets = await get('/wallets');
      const tag = await send('post', '/tags', { name: 'Rule tag' }).expect(201);
      const coffee = [
        { field: 'counterparty_name', operator: 'contains', value: 'contract coffee' },
        { field: 'direction', operator: 'equals', value: 'expense' },
      ];
      const ids: string[] = [];
      try {
        const tagging = await send('post', '/categorization-rules', {
          name: 'Coffee spending is tagged',
          conditions: coffee,
          result: { tagIds: [tag.body.id] },
        }).expect(201);
        ids.push(tagging.body.id);
        matches(CategorizationRuleContract, tagging.body);
        const broad = await send('post', '/categorization-rules', {
          name: 'Any coffee',
          conditions: [{ field: 'counterparty_name', operator: 'contains', value: 'coffee' }],
          result: { categoryId: categories.body[1].id },
        }).expect(201);
        ids.push(broad.body.id);
        const byAccount = await send('post', '/categorization-rules', {
          name: 'This account',
          conditions: [{ field: 'wallet', operator: 'equals', value: wallets.body[0].id }],
          result: { categoryId: categories.body[1].id },
        }).expect(201);
        ids.push(byAccount.body.id);
        // A new rule goes on top.
        expect(byAccount.body.priority).toBeGreaterThan(broad.body.priority);

        // The broad rule first: it takes every row the tagging one matches.
        const order = [broad.body.id, tagging.body.id, byAccount.body.id];
        const reordered = await send('put', '/categorization-rules/order', { ids: order }).expect(200);
        matches(CategorizationRuleList, reordered.body);
        expect(reordered.body.data.map((rule: { id: string }) => rule.id)).toEqual(order);
        await send('put', '/categorization-rules/order', { ids: order.slice(1) }).expect(400);

        const preview = await send('post', '/categorization-rules/test', {
          conditions: coffee,
          ruleId: tagging.body.id,
        }).expect(200);
        matches(CategorizationRuleTestResult, preview.body);
        expect(preview.body.matchedTransactions).toBeGreaterThan(0);
        expect(preview.body.shadowed).toBe(preview.body.matchedTransactions);
        expect(preview.body.matches[0].wonBy).toEqual({ id: broad.body.id, name: 'Any coffee' });

        const applied = await send('post', `/categorization-rules/${tagging.body.id}/apply`).expect(200);
        matches(CategorizationRuleApplyResult, applied.body);
        expect(applied.body).toEqual({
          applied: 0,
          skippedManual: 0,
          tagged: preview.body.matchedTransactions,
          moved: 0,
          commented: 0,
          renamed: 0,
          excluded: 0,
        });
      } finally {
        for (const id of ids) {
          await send('delete', `/categorization-rules/${id}`).expect(204);
        }
      }
    });

    it('a rule with several values, a range and "any of these", saved, read back and previewed', async () => {
      const categories = await get('/categories?type=expense');
      const conditions = [
        { field: 'counterparty_name', operator: 'contains', value: ['contract coffee', 'no such shop'] },
        { field: 'amount', operator: 'between', value: 100000, valueTo: 200000 },
        { field: 'currency', operator: 'not_equals', value: 'XXX' },
      ];
      const created = await send('post', '/categorization-rules', {
        name: 'Coffee or a large sum',
        conditions,
        matchMode: 'any',
        result: { categoryId: categories.body[1].id },
      }).expect(201);
      try {
        matches(CategorizationRuleContract, created.body);
        expect(created.body.matchMode).toBe('any');
        expect(created.body.conditions).toEqual(conditions);

        const any = await send('post', '/categorization-rules/test', {
          conditions: conditions.slice(0, 2),
          matchMode: 'any',
        }).expect(200);
        matches(CategorizationRuleTestResult, any.body);
        const all = await send('post', '/categorization-rules/test', {
          conditions: conditions.slice(0, 2),
        }).expect(200);
        // Coffee rows are no large sums: any of the two finds them, both together find none.
        expect(any.body.matchedTransactions).toBeGreaterThan(0);
        expect(all.body.matchedTransactions).toBe(0);

        const back = await send('put', `/categorization-rules/${created.body.id}`, {
          matchMode: 'all',
        }).expect(200);
        expect(back.body.matchMode).toBe('all');
        // A range the wrong way round, and a rule with no conditions left, are refused.
        await send('put', `/categorization-rules/${created.body.id}`, {
          conditions: [{ field: 'amount', operator: 'between', value: 20, valueTo: 10 }],
        }).expect(400);
        await send('put', `/categorization-rules/${created.body.id}`, { conditions: [] }).expect(400);
      } finally {
        await send('delete', `/categorization-rules/${created.body.id}`).expect(204);
      }
    });

    it('a rule with a group and conditions on the category, tags and comment, previewed below another and applied', async () => {
      const categories = await get('/categories?type=expense');
      // The category the coffee row was entered with, by hand.
      const categoryId: string = categories.body[0].id;
      const tag = await send('post', '/tags', { name: 'Filed coffee' }).expect(201);
      const ids: string[] = [];
      try {
        const files = await send('post', '/categorization-rules', {
          name: 'Coffee filed',
          conditions: [{ field: 'counterparty_name', operator: 'contains', value: 'contract coffee' }],
          result: { categoryId: categories.body[1].id, comment: 'Filed by rule' },
        }).expect(201);
        ids.push(files.body.id);
        const conditions = [
          { field: 'category', operator: 'equals', value: categoryId },
          {
            matchMode: 'any',
            conditions: [
              { field: 'tags', operator: 'is_empty', value: '' },
              { field: 'comment', operator: 'equals', value: 'filed by rule' },
            ],
          },
        ];
        const nested = await send('post', '/categorization-rules', {
          name: 'Filed coffee is tagged',
          conditions,
          result: { tagIds: [tag.body.id] },
        }).expect(201);
        ids.push(nested.body.id);
        matches(CategorizationRuleContract, nested.body);
        expect(nested.body.conditions).toEqual(conditions);
        // The filing rule first: the nested one reads the comment it sets, and the
        // category a person picked, which no rule takes over.
        await send('put', '/categorization-rules/order', { ids }).expect(200);
        const list = await get('/categorization-rules');
        matches(CategorizationRuleList, list.body);

        const preview = await send('post', '/categorization-rules/test', {
          conditions,
          ruleId: nested.body.id,
        }).expect(200);
        matches(CategorizationRuleTestResult, preview.body);
        expect(preview.body.matchedTransactions).toBeGreaterThan(0);
        expect(
          preview.body.matches.some((match: { matchReason: string }) =>
            match.matchReason.includes('(set by "Coffee filed")'),
          ),
        ).toBe(true);

        const applied = await send('post', `/categorization-rules/${nested.body.id}/apply`).expect(200);
        matches(CategorizationRuleApplyResult, applied.body);
        expect(applied.body.tagged).toBe(preview.body.matchedTransactions);
        // Tagged now, none of those rows passes "no tags" any more.
        const before = new Set(preview.body.matches.map((match: { id: string }) => match.id));
        const untagged = await send('post', '/categorization-rules/test', {
          conditions: [conditions[0], { field: 'tags', operator: 'is_empty', value: '' }],
          ruleId: nested.body.id,
        }).expect(200);
        expect(untagged.body.matches.filter((match: { id: string }) => before.has(match.id))).toEqual([]);

        // A blank check carries no value, and a category is named by its id.
        await send('put', `/categorization-rules/${nested.body.id}`, {
          conditions: [{ field: 'comment', operator: 'is_empty', value: 'x' }],
        }).expect(400);
        await send('put', `/categorization-rules/${nested.body.id}`, {
          conditions: [{ field: 'category', operator: 'equals', value: 'Groceries' }],
        }).expect(400);
        // Groups go one level deep.
        await send('put', `/categorization-rules/${nested.body.id}`, {
          conditions: [{ matchMode: 'any', conditions: [{ matchMode: 'all', conditions }] }],
        }).expect(400);
      } finally {
        for (const id of ids) {
          await send('delete', `/categorization-rules/${id}`).expect(204);
        }
        await send('delete', `/tags/${tag.body.id}`);
      }
    });

    it('a rule that writes a comment and gives a payee by name, applied to existing rows', async () => {
      const conditions = [
        { field: 'counterparty_name', operator: 'contains', value: 'contract coffee' },
      ];
      const created = await send('post', '/categorization-rules', {
        name: 'Coffee is the corner café',
        conditions,
        result: { comment: 'Team coffee', payeeName: 'Corner Café' },
      }).expect(201);
      try {
        matches(CategorizationRuleContract, created.body);
        // The name became the workspace's payee; the rule keeps its id.
        expect(created.body.result.comment).toBe('Team coffee');
        expect(created.body.result.payeeName).toBeUndefined();
        const payee = await get(`/payees/${created.body.result.payeeId}`);
        expect(payee.body.name).toBe('Corner Café');

        const preview = await send('post', '/categorization-rules/test', { conditions }).expect(200);
        const applied = await send('post', `/categorization-rules/${created.body.id}/apply`).expect(200);
        matches(CategorizationRuleApplyResult, applied.body);
        expect(applied.body.renamed).toBe(preview.body.matchedTransactions);
        expect(applied.body.commented).toBeGreaterThan(0);
        // A second run finds nothing left to write.
        const again = await send('post', `/categorization-rules/${created.body.id}/apply`).expect(200);
        expect(again.body).toEqual({
          applied: 0,
          skippedManual: 0,
          tagged: 0,
          moved: 0,
          commented: 0,
          renamed: 0,
          excluded: 0,
        });
      } finally {
        await send('delete', `/categorization-rules/${created.body.id}`).expect(204);
      }
    });

    it('GET /categorization-rules/suggestions offers a payee filed by hand again and again', async () => {
      const categories = await get('/categories?type=expense');
      const merchant = 'Suggested Bakery';
      for (const amount of ['3.10', '4.20', '5.30']) {
        await request(app.getHttpServer())
          .post('/statements/manual-expense')
          .set('Authorization', `Bearer ${owner.token}`)
          .set('x-workspace-id', owner.workspaceId)
          .field('amount', amount)
          .field('currency', 'USD')
          .field('merchant', merchant)
          .field('categoryId', categories.body[2].id)
          .field('date', '2026-10-0' + amount[0])
          .expect(201);
      }

      const suggestions = await get('/categorization-rules/suggestions');
      matches(CategorizationRuleSuggestionList, suggestions.body);
      expect(suggestions.body.data).toContainEqual(
        expect.objectContaining({ categoryId: categories.body[2].id, decidedCount: 3 }),
      );
    });
  });

  describe('forecast', () => {
    it('GET /forecast, with the subscriptions above as events', async () => {
      const res = await get('/forecast?days=90');
      matches(ForecastResponse, res.body);
      expect(res.body.events.length).toBeGreaterThan(0);
      matches(ForecastResponse, (await get('/forecast?days=30&expenseFactor=1.2')).body);
    });
  });

  describe('invoices', () => {
    let clientId: string;
    let invoiceId: string;

    beforeAll(async () => {
      const send = (method: 'post' | 'put', url: string, body?: object) =>
        request(app.getHttpServer())
          [method](url)
          .set('Authorization', `Bearer ${owner.token}`)
          .set('x-workspace-id', owner.workspaceId)
          .send(body);
      // Sending needs the seller's details on the document.
      await send('put', '/business-profile', {
        legalName: 'Contract Studio',
        addressLines: '1 Main St',
      }).expect(200);
      const client = await send('post', '/clients', {
        name: 'Acme GmbH',
        email: 'billing@acme.example',
        currency: 'USD',
        peppolId: '0208:0428643097',
      }).expect(201);
      clientId = client.body.id;
      const invoice = await send('post', '/invoices', {
        clientId,
        issueDate: '2026-01-05',
        dueDate: '2026-02-04',
        currency: 'USD',
        lineItems: [{ description: 'Design work', quantity: 2, unitPrice: 150.5 }],
      }).expect(201);
      invoiceId = invoice.body.id;
      await send('put', `/invoices/${invoiceId}/send`).expect(200);
      await send('post', '/credit-notes', {
        reason: 'Discount',
        applications: [{ invoiceId, amount: 20 }],
      }).expect(201);
      // No SMTP in the test env: the attempt is still recorded, as skipped or failed.
      await send('post', `/invoices/${invoiceId}/deliveries`, {});
    }, 60_000);

    it('GET /clients and /clients/:id', async () => {
      matches(ClientList, (await get('/clients')).body);
      matches(Client, (await get(`/clients/${clientId}`)).body);
    });

    it('GET /invoices and /invoices/:id, money as decimal strings', async () => {
      const list = await get('/invoices');
      matches(InvoiceListPage, list.body);
      const one = await get(`/invoices/${invoiceId}`);
      matches(Invoice, one.body);
      expect(one.body.total).toBe('301.00');
      expect(one.body.lineItems[0].unitPrice).toBe('150.50');
      expect(one.body.amountCredited).toBe(20);
    });

    it('GET the ageing, settings, late fee, deliveries and credit notes', async () => {
      matches(AgeingReport, (await get('/invoices/ageing')).body);
      matches(InvoiceSettings, (await get('/invoices/settings')).body);
      matches(LateFeeQuote, (await get(`/invoices/clients/${clientId}/late-fee`)).body);
      matches(InvoiceDeliveryList, (await get(`/invoices/${invoiceId}/deliveries`)).body);
      const notes = await get(`/invoices/${invoiceId}/credit-notes`);
      matches(CreditNoteList, notes.body);
      expect(notes.body).toHaveLength(1);
    });

    it('GET /invoices/:id/peppol and POST /peppol/lookup', async () => {
      await dataSource.query(
        `INSERT INTO peppol_connections (workspace_id, api_key_id, api_secret, company_id, sender_peppol_id)
         VALUES ($1, 'key_c', $2, 'c_1', '9930:DE123456789')`,
        [owner.workspaceId, encryptText('secret_c')],
      );
      await dataSource.query(
        `INSERT INTO peppol_transmissions
           (workspace_id, invoice_id, recipient, format, doc_type_id, provider_document_id, document_xml, status, failure)
         VALUES ($1, $2, '0208:0428643097', 'peppol_bis', 'urn:x', 'doc_1', '<Invoice/>', 'failed', 'Receiver rejected')`,
        [owner.workspaceId, invoiceId],
      );
      const log = await get(`/invoices/${invoiceId}/peppol`);
      matches(PeppolTransmissionList, log.body);
      expect(log.body).toHaveLength(1);

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
        async () =>
          new Response(
            JSON.stringify({
              success: true,
              isValid: true,
              companyName: 'Klant NV',
              supportedDocuments: [{ docTypeId: PEPPOL_DOCTYPES.bisInvoice, name: 'Invoice' }],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
      );
      try {
        const lookup = await request(app.getHttpServer())
          .post('/peppol/lookup')
          .set('Authorization', `Bearer ${owner.token}`)
          .set('x-workspace-id', owner.workspaceId)
          .send({ peppolId: '0208:0428643097' })
          .expect(201);
        matches(PeppolLookup, lookup.body);
        expect(lookup.body).toEqual({ registered: true, companyName: 'Klant NV', formats: ['peppol_bis'] });
      } finally {
        fetchSpy.mockRestore();
      }
    });
  });

  describe('payables', () => {
    let payableId: string;

    beforeAll(async () => {
      const post = (url: string, body: object) =>
        request(app.getHttpServer())
          .post(url)
          .set('Authorization', `Bearer ${owner.token}`)
          .set('x-workspace-id', owner.workspaceId)
          .send(body)
          .expect(201);
      const tag = await post('/tags', { name: 'Contract Bills', color: '#22c55e' });
      const payable = await post('/payables', {
        vendor: 'Contract Coffee',
        amount: 120.4,
        currency: 'USD',
        dueDate: '2026-12-01',
        tagIds: [tag.body.id],
      });
      payableId = payable.body.id;
      await post(`/payables/${payableId}/payments`, { amount: 20, paidOn: '2026-10-01' });
    });

    it('POST /payables with a payment answers the settled bill', async () => {
      const wallet = await request(app.getHttpServer())
        .post('/wallets')
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .send({ name: 'Contract Till', currency: 'USD' })
        .expect(201);
      const enter = () =>
        request(app.getHttpServer())
          .post('/payables')
          .set('Authorization', `Bearer ${owner.token}`)
          .set('x-workspace-id', owner.workspaceId)
          .set('idempotency-key', 'contract-settled-bill')
          .send({
            direction: 'receivable',
            vendor: 'Contract Client',
            amount: 75,
            currency: 'USD',
            status: 'paid',
            payment: { payFromWalletId: wallet.body.id, paidOn: '2026-10-01' },
          })
          .expect(201);
      const settled = await enter();
      expect(settled.body).toMatchObject({ status: 'paid', paidAmount: '75.00' });
      expect(settled.body.linkedTransactionId).toEqual(expect.any(String));

      // The same form sent again answers the same bill, with no second transaction.
      const repeated = await enter();
      expect(repeated.body.id).toBe(settled.body.id);
      const [{ count }] = await dataSource.query(
        `SELECT COUNT(*)::int AS count FROM transactions
          WHERE workspace_id = $1 AND counterparty_name = 'Contract Client'`,
        [owner.workspaceId],
      );
      expect(count).toBe(1);
    });

    it('GET /payables (both directions) and /payables/:id', async () => {
      const bills = await get('/payables?direction=payable');
      matches(PayableListPage, bills.body);
      expect(bills.body.data[0].paidAmount).toBe('20.00');
      // The sent invoice above put a receivable here.
      const receivables = await get('/payables?direction=receivable');
      matches(PayableListPage, receivables.body);
      expect(receivables.body.data.length).toBeGreaterThan(0);
      const one = await get(`/payables/${payableId}`);
      matches(Payable, one.body);
      expect(one.body.tags.map((tag: { name: string }) => tag.name)).toEqual(['Contract Bills']);
      const tagged = await get(`/payables?direction=payable&tagId=${one.body.tags[0].id}`);
      matches(PayableListPage, tagged.body);
      expect(tagged.body.data.map((bill: { id: string }) => bill.id)).toEqual([payableId]);
    });

    it('GET /item-images/payables and /item-images/transactions, with data', async () => {
      const send = (url: string, body: object) =>
        request(app.getHttpServer())
          .post(url)
          .set('Authorization', `Bearer ${owner.token}`)
          .set('x-workspace-id', owner.workspaceId)
          .send(body)
          .expect(201);
      const sale = await send('/payables', {
        direction: 'receivable',
        vendor: 'Sold electric guitar',
        amount: 300,
        currency: 'USD',
      });
      const [transaction] = await dataSource.query(
        'SELECT id FROM transactions WHERE workspace_id = $1 ORDER BY created_at LIMIT 1',
        [owner.workspaceId],
      );
      const subscription = await send('/subscriptions', {
        vendorName: 'Contract Stream',
        amount: 5,
        frequency: 'monthly',
        currency: 'USD',
        vendorDomain: 'example.com',
      });
      // Picking a picture needs Wikidata, and matching a charge needs a bank row: both straight in.
      await dataSource.query(
        `INSERT INTO subscription_charges
           (workspace_id, subscription_id, transaction_id, amount, currency, charge_date, expected_amount, match_status)
         VALUES ($1, $2, $3, 5, 'USD', CURRENT_DATE, 5, 'matched')`,
        [owner.workspaceId, subscription.body.id, transaction.id],
      );
      await dataSource.query(
        `INSERT INTO item_images (workspace_id, transaction_id, payable_id, file_name, label)
         VALUES ($1, $2, NULL, 'contract-item.png', 'Example Mini'),
                ($1, NULL, $3, 'contract-bill.png', NULL)`,
        [owner.workspaceId, transaction.id, payableId],
      );

      const bills = await get(`/item-images/payables?ids=${payableId},${sale.body.id}`);
      matches(ItemImageList, bills.body);
      expect(bills.body.images).toEqual([
        { subjectId: payableId, url: '/uploads/item-images/contract-bill.png', label: null },
      ]);
      expect(bills.body.kinds).toEqual([{ subjectId: sale.body.id, kind: 'guitar' }]);

      const rows = await get(`/item-images/transactions?ids=${transaction.id}`);
      matches(ItemImageList, rows.body);
      expect(rows.body.images[0].label).toBe('Example Mini');
      expect(rows.body.vendors).toEqual([
        {
          subjectId: transaction.id,
          name: 'Contract Stream',
          domain: 'example.com',
          logoUrl: null,
          website: null,
        },
      ]);
    });

    it('GET /payables/summary, payments and payment candidates', async () => {
      matches(PayablesSummary, (await get('/payables/summary?direction=payable')).body);
      const payments = await get(`/payables/${payableId}/payments`);
      matches(PayablePaymentList, payments.body);
      expect(payments.body).toHaveLength(1);
      matches(PaymentCandidateList, (await get(`/payables/${payableId}/payment-candidates`)).body);
    });

    it('a repeating bill, its occurrence actions and "not this payment"', async () => {
      const send = (method: 'post' | 'put', url: string, body: object) =>
        request(app.getHttpServer())
          [method](url)
          .set('Authorization', `Bearer ${owner.token}`)
          .set('x-workspace-id', owner.workspaceId)
          .send(body)
          .expect(method === 'post' ? 201 : 200);
      const rule = {
        frequency: 'monthly',
        interval: 1,
        startDate: '2027-03-31',
        monthDay: 'last',
        shift: 'next',
        count: 12,
      };
      const created = await send('post', '/payables', {
        vendor: 'Contract Rent',
        amount: 800,
        currency: 'USD',
        remindDaysBefore: 5,
        recurrence: rule,
      });
      matches(Payable, created.body);
      expect(created.body).toMatchObject({
        recurrence: rule,
        seriesId: created.body.id,
        occurrenceDate: '2027-03-31',
        baseAmount: null,
        skippedAt: null,
        remindDaysBefore: 5,
      });
      const id = created.body.id;
      const moved = await send('put', `/payables/${id}/occurrence`, {
        action: 'move',
        dueDate: '2027-04-02',
      });
      matches(Payable, moved.body);
      expect(moved.body).toMatchObject({ dueDate: '2027-04-02', occurrenceDate: '2027-03-31' });
      const changed = await send('put', `/payables/${id}/occurrence`, {
        action: 'amount',
        amount: 850,
      });
      matches(Payable, changed.body);
      expect(changed.body).toMatchObject({ amount: '850.00', baseAmount: '800.00' });
      const skipped = await send('put', `/payables/${id}/occurrence`, { action: 'skip' });
      matches(Payable, skipped.body);
      expect(skipped.body.skippedAt).toEqual(expect.any(String));

      const [row] = await dataSource.query(
        'SELECT id FROM transactions WHERE workspace_id = $1 LIMIT 1',
        [owner.workspaceId],
      );
      const rejected = await send('post', `/payables/${payableId}/match-rejections`, {
        transactionId: row.id,
      });
      matches(Payable, rejected.body);
      expect(rejected.body.id).toBe(payableId);
    });
  });

  describe('settings and account', () => {
    const send = (method: 'post' | 'put', url: string, body: object) =>
      request(app.getHttpServer())
        [method](url)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .send(body);

    it('GET /auth/2fa and /auth/sessions', async () => {
      matches(TwoFactorStatus, (await get('/auth/2fa')).body);
      const sessions = await get('/auth/sessions');
      matches(UserSessionList, sessions.body);
      expect(sessions.body.length).toBeGreaterThan(0);
    });

    it('GET /backups/config before and after setup, and /backups/runs', async () => {
      // Not set up: Nest sends null as an empty body, which the client reads as ''.
      expect((await get('/backups/config')).text).toBe('');
      await send('put', '/backups/config', {
        destinationKind: 'local',
        password: 'contract-backup-pass',
      }).expect(200);
      const config = await get('/backups/config');
      matches(BackupConfiguration, config.body);
      expect(config.body.passwordConfigured).toBe(true);
      await dataSource.getRepository(BackupRun).save({
        workspaceId: owner.workspaceId,
        configurationId: config.body.id,
        trigger: BackupRunTrigger.MANUAL,
        status: BackupRunStatus.SUCCEEDED,
        sizeBytes: '2048',
        startedAt: new Date(),
        finishedAt: new Date(),
      });
      const runs = await get('/backups/runs');
      matches(BackupRunList, runs.body);
      expect(runs.body[0].sizeBytes).toBe('2048');
    });

    it('GET /business-profile, never saved and saved', async () => {
      // A workspace of its own: the invoices above already saved this one's profile.
      const workspace = await send('post', '/workspaces', { name: 'Contracts Fresh' }).expect(201);
      const fresh = await request(app.getHttpServer())
        .get('/business-profile')
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', workspace.body.id)
        .expect(200);
      matches(BusinessProfileResponse, fresh.body);
      expect(fresh.body.missingRequired).toEqual(['legalName', 'addressLines']);
      const saved = await get('/business-profile');
      matches(BusinessProfileResponse, saved.body);
      expect(saved.body.missingRequired).toEqual([]);
    });

    it('GET exchange-rate coverage, notification preferences and integration settings', async () => {
      matches(ExchangeRateCoverage, (await get('/exchange-rates/coverage')).body);
      const preferences = await get('/notifications/preferences');
      matches(NotificationPreferences, preferences.body);
      expect(Object.keys(preferences.body.channels).length).toBeGreaterThan(0);
      matches(TelegramBotStatus, (await get('/settings/notifications/telegram')).body);
      matches(TelegramReportPage, (await get('/telegram/reports')).body);
      matches(PushPublicKey, (await get('/push/public-key')).body);
    });

    it('GET /users, /users/:id/permissions and /users/me/disclaimer', async () => {
      // The admin page is for the instance admin, not a workspace owner.
      await dataSource.query('UPDATE users SET role = $1 WHERE id = $2', ['admin', owner.userId]);
      const users = await get('/users');
      matches(AdminUserList, users.body);
      expect(users.body.length).toBeGreaterThan(0);
      matches(UserPermissions, (await get(`/users/${users.body[0].id}/permissions`)).body);
      matches(DisclaimerStatus, (await get('/users/me/disclaimer')).body);
    });

    it('GET /system/update, with a release and an updater run', async () => {
      await dataSource.query('UPDATE users SET role = $1 WHERE id = $2', ['admin', owner.userId]);
      const dir = path.join(process.cwd(), 'update');
      const created = !existsSync(dir);
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, 'heartbeat'), '');
      writeFileSync(
        path.join(dir, 'status.json'),
        JSON.stringify({
          state: 'failed',
          tag: 'v1.3.0',
          step: 'pull',
          message: 'manifest unknown',
          backup: 'backup_20261016_100000.sql',
          startedAt: '2026-10-16T10:00:00Z',
          finishedAt: '2026-10-16T10:01:00Z',
        }),
      );
      const originalFetch = global.fetch;
      const originalVersion = process.env.APP_VERSION;
      process.env.APP_VERSION = 'v1.2.0';
      global.fetch = (async () =>
        new Response(
          JSON.stringify({
            tag_name: 'v1.3.0',
            html_url: 'https://github.com/stoic-budget/stoic-budget/releases/tag/v1.3.0',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )) as typeof fetch;
      try {
        const status = await get('/system/update');
        matches(SystemUpdateStatus, status.body);
        expect(status.body).toMatchObject({
          currentVersion: 'v1.2.0',
          latestVersion: 'v1.3.0',
          updateAvailable: true,
          updaterAvailable: true,
          run: { state: 'failed', step: 'pull' },
        });
      } finally {
        global.fetch = originalFetch;
        process.env.APP_VERSION = originalVersion;
        if (created) rmSync(dir, { recursive: true, force: true });
        else for (const file of ['heartbeat', 'status.json']) rmSync(path.join(dir, file), { force: true });
      }
    });

    it('GET /workspaces/invitations/:token', async () => {
      const invite = await send('post', `/workspaces/${owner.workspaceId}/invitations`, {
        email: `contracts-invitee-${Date.now()}@example.com`,
        role: 'member',
      }).expect(201);
      const preview = await request(app.getHttpServer())
        .get(`/workspaces/invitations/${invite.body.invitation.token}`)
        .expect(200);
      matches(InvitationPreview, preview.body);
    });
  });

  describe('storage, receipts and attachments', () => {
    let statementId: string;
    let transactionId: string;
    let tagId: string;
    let receiptId: string;
    const send = (method: 'post' | 'put', url: string, body: object) =>
      request(app.getHttpServer())
        [method](url)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .send(body);

    beforeAll(async () => {
      const files = await get('/storage/files');
      statementId = files.body[0].id;
      const rows = await get(`/transactions?statement_id=${statementId}`);
      transactionId = rows.body.data[0].id;
      tagId = (
        await send('post', '/tags', {
          name: 'Contracts',
          color: '#22c55e',
          description: 'Tagged for the contract run',
          tagDate: '2026-09-03',
        }).expect(201)
      ).body.id;
      await send('put', `/transactions/${transactionId}/tags`, { tagIds: [tagId] }).expect(200);
      await send('post', '/storage/folders', { name: 'Contracts folder', tagId }).expect(201);
      await send('post', '/storage/views', { name: 'Contracts view', filters: { search: 'x' } }).expect(
        201,
      );
      await send('post', `/storage/files/${statementId}/share`, {
        permission: 'download',
        password: 'contract-share',
        description: 'For the accountant',
      }).expect(201);
      const member = await registerAccount(app, `contracts-member-${Date.now()}@example.com`, 'Member');
      const invite = await send('post', `/workspaces/${owner.workspaceId}/invitations`, {
        email: member.email,
        role: 'member',
      }).expect(201);
      await request(app.getHttpServer())
        .post(`/workspaces/invitations/${invite.body.invitation.token}/accept`)
        .set('Authorization', `Bearer ${member.token}`)
        .expect(200);
      await send('post', `/storage/files/${statementId}/permissions`, {
        userId: member.email,
        permissionType: 'viewer',
      }).expect(201);
      await request(app.getHttpServer())
        .post(`/transactions/${transactionId}/attachments`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .attach('file', Buffer.from('%PDF-1.4 contract'), {
          filename: 'invoice.pdf',
          contentType: 'application/pdf',
        })
        .expect(201);
      const categories = await get('/categories?type=expense');
      const receipt = await dataSource.getRepository(Receipt).save({
        userId: owner.userId,
        workspaceId: owner.workspaceId,
        source: ReceiptSource.SCAN,
        subject: 'Contract Coffee receipt',
        sender: 'scan',
        receivedAt: new Date(),
        status: ReceiptStatus.NEEDS_REVIEW,
        transactionId,
        confidence: 0.87,
        taxAmount: 1.5,
        metadata: { attachments: [{ id: 'a1', filename: 'r.jpg', mimeType: 'image/jpeg', size: 10 }] },
        parsedData: {
          amount: 42.5,
          currency: 'USD',
          vendor: 'Contract Coffee',
          categoryId: categories.body[0].id,
          lineItems: [
            { description: 'Coffee', amount: 30 },
            { description: 'Cake', amount: 12.5, categoryId: categories.body[1].id },
          ],
        },
      });
      receiptId = receipt.id;
      await send('put', `/receipts/${receiptId}/tags`, { tagIds: [tagId] }).expect(200);
    });

    it('GET /tags, with how often each tag is used, and /receipts/:id/tags', async () => {
      const tags = await get('/tags');
      matches(TagList, tags.body);
      const links = await get('/tags/transaction-links');
      matches(TransactionTagLinks, links.body);
      expect(links.body).toContainEqual({ transactionId, tagId });
      const contracts = tags.body.find((tag: { id: string }) => tag.id === tagId);
      expect(contracts).toMatchObject({
        name: 'Contracts',
        description: 'Tagged for the contract run',
        tagDate: '2026-09-03',
      });
      // The transaction and the receipt carry it.
      expect(contracts.usageCount).toBeGreaterThanOrEqual(2);
      const onReceipt = await get(`/receipts/${receiptId}/tags`);
      matches(StorageTagList, onReceipt.body);
      expect(onReceipt.body).toEqual([expect.objectContaining({ id: tagId, name: 'Contracts' })]);
    });

    it('GET /storage/files, /storage/files/:id, folders, tags and views', async () => {
      const files = await get('/storage/files');
      matches(StorageFileList, files.body);
      const details = await get(`/storage/files/${statementId}`);
      matches(StorageFileDetails, details.body);
      expect(details.body.sharedLinks[0].password).toBe('******');
      expect(details.body.permissions).toHaveLength(1);
      expect(details.body.transactions.length).toBeGreaterThan(0);
      // The drawer opened from these rows (Review, the documents list) files the payee.
      const payees = details.body.transactions.map((tx: { payee?: { name: string } | null }) => tx.payee);
      expect(payees.some(Boolean)).toBe(true);
      matches(StorageFolderList, (await get('/storage/folders')).body);
      matches(StorageTagList, (await get('/storage/tags')).body);
      matches(StorageViewList, (await get('/storage/views')).body);
    });

    it('GET /storage/shared/:token, public', async () => {
      const details = await get(`/storage/files/${statementId}`);
      const res = await request(app.getHttpServer())
        .get(`/storage/shared/${details.body.sharedLinks[0].token}`)
        .set('x-share-password', 'contract-share')
        .expect(200);
      matches(SharedFileAccess, res.body);
      expect(res.body.transactions.length).toBeGreaterThan(0);
      // The owner's own answer names the split group; the anonymous one leaves it out.
      expect(details.body.transactions[0]).toHaveProperty('splitGroupId');
      for (const row of res.body.transactions) expect(row).not.toHaveProperty('splitGroupId');
    });

    it('GET /statements/:id', async () => {
      matches(StatementDetail, (await get(`/statements/${statementId}`)).body);
    });

    it('GET /statements/:id/copies', async () => {
      const res = await get(`/statements/${statementId}/copies`);
      matches(StatementCopies, res.body);
      expect(res.body).toEqual({ copies: 0 });
      // The other statements going with it are ids: anything else is a 400, not a failed query.
      await request(app.getHttpServer())
        .get(`/statements/${statementId}/copies?with=not-an-id`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .expect(400);
      const together = await get(`/statements/${statementId}/copies?with=${randomUUID()}`);
      expect(together.body).toEqual({ copies: 0 });
    });

    it('GET /transactions/:id/tags and /attachments', async () => {
      const tags = await get(`/transactions/${transactionId}/tags`);
      matches(StorageTagList, tags.body);
      expect(tags.body).toHaveLength(1);
      const attachments = await get(`/transactions/${transactionId}/attachments`);
      matches(TransactionAttachmentList, attachments.body);
      expect(attachments.body).toHaveLength(1);
    });

    it('GET /receipts, /receipts/:id, its matches and its split', async () => {
      const page = await get('/receipts');
      matches(ReceiptListPage, page.body);
      expect(page.body.data.length).toBeGreaterThan(0);
      const one = await get(`/receipts/${receiptId}`);
      matches(ReceiptRecord, one.body);
      expect(one.body.category).not.toBeNull();
      matches(ReceiptTransactionMatches, (await get(`/receipts/${receiptId}/transaction-matches`)).body);
      matches(ReceiptSplitSuggestion, (await get(`/receipts/${receiptId}/split-suggestion`)).body);
    });
  });

  describe('custom tables', () => {
    let tableId: string;
    let shareToken: string;
    const send = (method: 'post' | 'patch', url: string, body: object) =>
      request(app.getHttpServer())
        [method](url)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .send(body);

    beforeAll(async () => {
      const categories = await get('/categories?type=expense');
      const table = await send('post', '/custom-tables', {
        name: 'Contract costs',
        description: 'Checked against its contract',
        categoryId: categories.body[0].id,
      }).expect(201);
      tableId = table.body.id;
      const amount = await send('post', `/custom-tables/${tableId}/columns`, {
        title: 'Amount',
        type: 'number',
      }).expect(201);
      const vendor = await send('post', `/custom-tables/${tableId}/columns`, {
        title: 'Vendor',
        type: 'text',
      }).expect(201);
      await send('post', `/custom-tables/${tableId}/columns`, {
        title: 'Kind',
        type: 'select',
        config: { options: ['Rent', 'Food'] },
      }).expect(201);
      for (const [value, name] of [
        [120.5, 'Landlord'],
        [30, 'Cafe'],
        [30, 'Cafe'],
      ] as const) {
        await send('post', `/custom-tables/${tableId}/rows`, {
          data: { [amount.body.key]: value, [vendor.body.key]: name },
        }).expect(201);
      }
      await send('patch', `/custom-tables/${tableId}/view-settings/summaries`, {
        summaries: [{ title: 'Total', expression: `SUM([${amount.body.key}])` }],
      }).expect(200);
      shareToken = (await send('post', `/custom-tables/${tableId}/shares`, {}).expect(201)).body.token;
    });

    it('GET /custom-tables and /custom-tables/:id', async () => {
      const list = await get('/custom-tables');
      matches(CustomTableList, list.body);
      expect(list.body.items[0].category).not.toBeNull();
      const detail = await get(`/custom-tables/${tableId}`);
      matches(CustomTableDetail, detail.body);
      expect(detail.body.columns).toHaveLength(3);
    });

    it('GET rows, aggregates, groups and summaries', async () => {
      const detail = await get(`/custom-tables/${tableId}`);
      const [amount, vendor] = detail.body.columns;
      const rows = await get(`/custom-tables/${tableId}/rows`);
      matches(CustomTableRowPage, rows.body);
      expect(rows.body.items).toHaveLength(3);
      const aggs = encodeURIComponent(
        JSON.stringify([
          { col: amount.key, fn: 'sum' },
          { col: vendor.key, fn: 'count' },
        ]),
      );
      matches(CustomTableAggregates, (await get(`/custom-tables/${tableId}/aggregates?aggs=${aggs}`)).body);
      const groups = await get(`/custom-tables/${tableId}/groups?groupBy=${vendor.key}&aggs=${aggs}`);
      matches(CustomTableGroups, groups.body);
      expect(groups.body.items.length).toBe(2);
      const summaries = await get(`/custom-tables/${tableId}/summaries`);
      matches(CustomTableSummaries, summaries.body);
      expect(summaries.body.items).toHaveLength(1);
    });

    it('GET /custom-tables/:id/money-total', async () => {
      const amounts = [250.25, -40];
      const table = await send('post', '/custom-tables', { name: 'Contract balance' }).expect(201);
      const money = await send('post', `/custom-tables/${table.body.id}/columns`, {
        title: 'Amount',
        type: 'currency',
      }).expect(201);
      for (const value of amounts) {
        await send('post', `/custom-tables/${table.body.id}/rows`, {
          data: { [money.body.key]: value },
        }).expect(201);
      }
      const total = await get(`/custom-tables/${table.body.id}/money-total`);
      matches(CustomTableMoneyTotal, total.body);
      expect(total.body).toMatchObject({
        column: money.body.key,
        total: amounts.reduce((a, b) => a + b, 0),
        missingRates: [],
      });
    });

    it('GET /custom-tables/:id/aggregates and /groups: money over several currencies converts at today\'s rate (#648)', async () => {
      const table = await send('post', '/custom-tables', { name: 'ACME transfers' }).expect(201);
      const tableId = table.body.id;
      const column = async (title: string, type: string) =>
        (await send('post', `/custom-tables/${tableId}/columns`, { title, type }).expect(201)).body.key as string;
      const amount = await column('Amount', 'currency');
      const code = await column('Currency', 'text');
      const shop = await column('Shop', 'text');
      // A money column the user added keeps the one currency they chose for it.
      const mine = await column('Mine', 'currency');
      // As a table made from transactions has them: the source fills both, each row in its own currency.
      for (const [key, field] of [[amount, 'amount'], [code, 'currency']]) {
        await dataSource.query(
          `UPDATE custom_table_columns SET config = COALESCE(config, '{}'::jsonb) || jsonb_build_object('source', jsonb_build_object('kind', 'app_field', 'field', $1::text))
            WHERE table_id = $2 AND key = $3`,
          [field, tableId, key],
        );
      }
      // Invented codes with today's rate stored, so nothing is fetched.
      const [{ currency: workspaceCurrency }] = await dataSource.query(
        'SELECT currency FROM workspaces WHERE id = $1',
        [owner.workspaceId],
      );
      const today = new Date().toISOString().slice(0, 10);
      for (const [base, rate] of [['XTA', 2], ['XTB', 0.5]] as const) {
        await dataSource.query(
          `INSERT INTO exchange_rates (base_currency, target_currency, rate, rate_date, source)
           VALUES ($1, $2, $3, $4, 'e2e-648')
           ON CONFLICT (base_currency, target_currency, rate_date) DO UPDATE SET rate = $3`,
          [base, workspaceCurrency, rate, today],
        );
      }
      const rows: Array<[number, string, string]> = [
        [100, 'XTA', 'ACME Store'],
        [50, ' xta ', 'ACME Store'],
        [100, 'XTB', 'ACME Market'],
        [7, '', 'ACME Market'],
      ];
      for (const [value, currency, payee] of rows) {
        await send('post', `/custom-tables/${tableId}/rows`, {
          data: { [amount]: value, [code]: currency, [shop]: payee, [mine]: 10 },
        }).expect(201);
      }
      const aggs = encodeURIComponent(
        JSON.stringify([
          { col: amount, fn: 'sum' },
          { col: amount, fn: 'count' },
          { col: mine, fn: 'sum' },
        ]),
      );
      const groupsBy = async (key: string) =>
        matches(CustomTableGroups, (await get(`/custom-tables/${tableId}/groups?groupBy=${key}&aggs=${aggs}`)).body).items;

      const totals = matches(CustomTableAggregates, (await get(`/custom-tables/${tableId}/aggregates?aggs=${aggs}`)).body);
      const byShop = Object.fromEntries((await groupsBy(shop)).map(group => [group.key, group.aggregates[0]]));
      const byCode = Object.fromEntries((await groupsBy(code)).map(group => [group.key, group.aggregates[0]]));

      await dataSource.query("DELETE FROM exchange_rates WHERE source = 'e2e-648'");
      // 150 XTA and 100 XTB are not 257 of anything: each converts at today's rate, a
      // row without a code is in the workspace currency; the count and the user's own column stay.
      const converted = { currency: workspaceCurrency, convertedAtTodayRate: true };
      expect(totals.items).toEqual([
        { col: amount, fn: 'sum', value: 150 * 2 + 100 * 0.5 + 7, ...converted },
        { col: amount, fn: 'count', value: 4 },
        { col: mine, fn: 'sum', value: 40 },
      ]);
      // " xta " is XTA: the store's group is one currency, added as it is and says which.
      expect(byShop['ACME Store']).toEqual({ col: amount, fn: 'sum', value: 150, currency: 'XTA' });
      expect(byShop['ACME Market']).toEqual({ col: amount, fn: 'sum', value: 100 * 0.5 + 7, ...converted });
      expect(byCode.XTB).toEqual({ col: amount, fn: 'sum', value: 100, currency: 'XTB' });
    });

    it('GET the public share and /reports/custom-tables/available', async () => {
      const view = await request(app.getHttpServer())
        .get(`/public/custom-tables/${shareToken}`)
        .expect(200);
      matches(SharedTableView, view.body);
      const rows = await request(app.getHttpServer())
        .get(`/public/custom-tables/${shareToken}/rows`)
        .expect(200);
      matches(SharedTableRows, rows.body);
      expect(rows.body.items).toHaveLength(3);
      matches(AvailableCustomTables, (await get('/reports/custom-tables/available')).body);
    });
  });

  describe('tax', () => {
    const send = (method: 'post' | 'put', url: string, body: object) =>
      request(app.getHttpServer())
        [method](url)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .send(body);

    beforeAll(async () => {
      await send('put', '/tax/settings/jurisdiction', { code: 'DE' }).expect(200);
      const categories = await get('/categories?type=expense');
      const rates = await get('/tax-rates');
      await send('post', '/tax/rules', {
        categoryId: categories.body[0].id,
        taxRateCode: rates.body.find((rate: { code: string | null }) => rate.code).code,
        direction: 'expense',
      }).expect(201);
    });

    it('GET the jurisdictions, their rates, the workspace rates and settings', async () => {
      const jurisdictions = await get('/tax/jurisdictions');
      matches(TaxJurisdictionList, jurisdictions.body);
      expect(jurisdictions.body.length).toBeGreaterThan(10);
      matches(JurisdictionRateList, (await get('/tax/jurisdictions/DE/rates')).body);
      const rates = await get('/tax-rates');
      matches(TaxRateList, rates.body);
      expect(rates.body.length).toBeGreaterThan(0);
      matches(TaxRateList, (await get('/tax/settings/rates')).body);
      matches(WorkspaceTaxSettings, (await get('/tax/settings')).body);
      matches(TaxRuleList, (await get('/tax/rules')).body);
    });

    it('GET and PUT the VAT filing, the reserve, the deadlines and the year report', async () => {
      const year = new Date().getFullYear();
      matches(VatFilingSettings, (await get('/tax/settings/vat-filing')).body);
      const filing = await send('put', '/tax/settings/vat-filing', {
        frequency: 'monthly',
        extension: true,
      }).expect(200);
      matches(VatFilingSettings, filing.body);
      expect(filing.body).toEqual(expect.objectContaining({ frequency: 'monthly', extension: true }));
      await send('put', '/tax/settings/vat-filing', { frequency: null, extension: false }).expect(
        200,
      );

      const categories = await get('/categories?type=expense');
      const reserve = await send('put', '/tax/settings/reserve', {
        percent: 25,
        paymentsCategoryId: categories.body[0].id,
      }).expect(200);
      matches(TaxReserveSettings, reserve.body);
      matches(TaxReserveSettings, (await get('/tax/settings/reserve')).body);
      const amount = await get('/tax/settings/reserve/amount');
      matches(TaxReserve, amount.body);
      expect(amount.body.incomeTax).not.toBeNull();

      // Listed by the test source above: the open-source build has none of its own.
      const deadlines = await get('/tax/deadlines');
      matches(TaxDeadlineList, deadlines.body);
      expect(deadlines.body).toMatchObject([
        { kind: 'vat_return', periodEnd: `${year}-03-31`, done: false },
      ]);
      const filed = await send('put', '/tax/deadlines/filed-elsewhere', {
        kind: 'vat_return',
        periodEnd: `${year}-03-31`,
        filed: true,
      }).expect(200);
      matches(TaxDeadlineList, filed.body);
      expect(filed.body).toMatchObject([{ done: true, filedElsewhere: true }]);
      await send('put', '/tax/deadlines/filed-elsewhere', {
        kind: 'vat_return',
        periodEnd: `${year}-03-31`,
        filed: false,
      }).expect(200);

      // Marked tax-relevant, a category's rows are in the year report.
      await send('put', `/categories/${categories.body[0].id}`, { taxRelevant: true }).expect(200);
      matches(TaxYearReport, (await get(`/tax/year-report?year=${year}`)).body);

      matches(TaxReassessment, (await send('post', '/tax/settings/reassess', {}).expect(201)).body);
      const status = await send('put', '/tax/settings/vat-status', { status: 'registered' }).expect(
        200,
      );
      matches(VatStatusChange, status.body);
      matches(OfficialRatesCheck, (await get('/tax/settings/official-rates')).body);
    });

    it('GET /tax/returns/preview and /tax/returns/period', async () => {
      const period = 'periodStart=2026-01-01&periodEnd=2026-12-31';
      matches(TaxReturnPreview, (await get(`/tax/returns/preview?${period}`)).body);
      matches(TaxReturnRecord, (await get(`/tax/returns/period?${period}`)).body);
    });

  });

  describe('ledger and reconciliation', () => {
    beforeAll(async () => {
      matches(LedgerSettings, (await get('/ledger/settings')).body);
      await request(app.getHttpServer())
        .put('/ledger/settings')
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .send({ baseCurrency: 'USD' })
        .expect(200);
      // The worker books the history in the background. Integrity can read "up
      // to date" before the first job runs, so wait for the entries themselves.
      for (let attempt = 0; attempt < 60; attempt++) {
        const [integrity, entries] = await Promise.all([
          get('/ledger/integrity'),
          get('/ledger/entries'),
        ]);
        if (integrity.body.upToDate && entries.body.data.length > 0) {
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    }, 60_000);

    it('GET settings, integrity, accounts, entries and one entry', async () => {
      matches(LedgerSettings, (await get('/ledger/settings')).body);
      matches(LedgerIntegrity, (await get('/ledger/integrity')).body);
      const accounts = await get('/ledger/accounts');
      matches(LedgerAccountList, accounts.body);
      const entries = await get('/ledger/entries');
      matches(JournalEntryPage, entries.body);
      expect(entries.body.data.length).toBeGreaterThan(0);
      matches(JournalEntryDetail, (await get(`/ledger/entries/${entries.body.data[0].id}`)).body);
    });

    it('GET an account ledger and the trial balance', async () => {
      const entry = await get(
        `/ledger/entries/${(await get('/ledger/entries')).body.data[0].id}`,
      );
      const accountId = entry.body.lines[0].accountId;
      const ledger = await get(`/ledger/reports/accounts/${accountId}`);
      matches(AccountLedger, ledger.body);
      expect(ledger.body.lines.length).toBeGreaterThan(0);
      matches(TrialBalance, (await get('/ledger/reports/trial-balance')).body);
    });

    it('GET /reconciliation', async () => {
      matches(ReconciliationResponse, (await get('/reconciliation')).body);
    });
  });

  describe('the rest of the reads', () => {
    let transactionId: string;
    const send = (method: 'post' | 'put', url: string, body: object) =>
      request(app.getHttpServer())
        [method](url)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .send(body);

    beforeAll(async () => {
      transactionId = (await get('/transactions')).body.data[0].id;
      await send('post', '/notes', {
        entityType: 'transaction',
        entityId: transactionId,
        body: 'Ask about this one',
      }).expect(201);
      await send('post', '/reports/generate', {
        templateId: 'pnl',
        dateFrom: '2026-01-01',
        dateTo: '2026-12-31',
        format: 'csv',
      }).expect(201);
      await send('post', '/reports/schedules', {
        templateId: 'pnl',
        format: 'pdf',
        cadence: 'monthly',
        recipients: ['accountant@example.com'],
      }).expect(201);
      await send('post', '/webhook-endpoints', { name: 'Contract inbound' }).expect(201);
      await send('post', '/webhook-subscriptions', {
        name: 'Contract outbound',
        url: 'https://example.com/hooks/seneca',
        secret: 'contract-signing-secret',
        events: ['transaction.created'],
      }).expect(201);
    });

    it('GET activity, a usage count, a rate, the daily quote and the map styles', async () => {
      matches(WorkspaceActivity, (await get('/audit-events/activity?limit=8')).body);
      // A month long past has nothing in it; the activity above all happened now.
      const longAgo = await get('/audit-events/activity?limit=8&month=2000-01');
      matches(WorkspaceActivity, longAgo.body);
      expect(longAgo.body.items).toHaveLength(0);
      const categories = await get('/categories?type=expense');
      matches(CategoryUsageCount, (await get(`/categories/${categories.body[0].id}/usage-count`)).body);
      matches(ExchangeRateQuote, (await get('/exchange-rates?from=USD&to=USD')).body);
      const quote = await get('/insights/daily-quote');
      matches(DailyQuote, quote.body);
      const vote = await request(app.getHttpServer())
        .put(`/insights/daily-quote/${quote.body.quote.id}/vote`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .send({ vote: 1 })
        .expect(200);
      matches(QuoteVote, vote.body);
      expect(vote.body.vote).toBe(1);
      // The thumb comes back with the quote it was given to.
      expect((await get('/insights/daily-quote')).body.vote).toBe(1);
      matches(MapStyles, (await get('/maps/styles')).body);
      matches(WebsiteIconsStatus, (await get('/vendor-icons')).body);
    });

    it('GET notes and an allocation suggestion', async () => {
      const notes = await get(`/notes?entityType=transaction&entityId=${transactionId}`);
      matches(NoteList, notes.body);
      expect(notes.body.items).toHaveLength(1);
      matches(
        AllocationSuggestion,
        (await get(`/payables/allocation-suggestion/${transactionId}`)).body,
      );
    });

    it('GET who last edited a comment, after an edit', async () => {
      await send('put', `/transactions/${transactionId}`, { comments: 'Contract comment' }).expect(200);
      const edit = await get(`/transactions/${transactionId}/comment-edit`);
      matches(TransactionCommentEdit, edit.body);
      expect(edit.body.edit).toMatchObject({ by: 'you', name: null });
    });

    it('GET the report history and schedules, webhooks and a subscription', async () => {
      const history = await get('/reports/history');
      matches(ReportHistoryList, history.body);
      expect(history.body.length).toBeGreaterThan(0);
      matches(ReportScheduleList, (await get('/reports/schedules')).body);
      matches(WebhookEndpointList, (await get('/webhook-endpoints')).body);
      matches(WebhookSubscriptionList, (await get('/webhook-subscriptions')).body);
      const subscriptions = await get('/subscriptions');
      matches(SubscriptionDetail, (await get(`/subscriptions/${subscriptions.body[0].id}`)).body);
    });

    it('confirms a detected subscription and returns its charges', async () => {
      // Confirming records the charges detection found; it used to fail on the
      // charge table's match_status column.
      const detected = await dataSource.getRepository(Subscription).save({
        workspaceId: owner.workspaceId,
        vendorName: 'Contract Coffee',
        amount: 42.5,
        currency: 'USD',
        frequency: SubscriptionFrequency.MONTHLY,
        status: SubscriptionStatus.DETECTED,
        detectionMeta: { transactionIds: [transactionId] },
      });
      await send('post', `/subscriptions/${detected.id}/confirm`, {}).expect(201);
      const detail = await get(`/subscriptions/${detected.id}`);
      matches(SubscriptionDetail, detail.body);
      expect(detail.body.charges).toHaveLength(1);
    });
  });

  describe('reports, search and the remaining views', () => {
    it('GET the budget impact of an expense and the Stoic balance', async () => {
      const categories = await get('/categories?type=expense');
      matches(
        BudgetImpact,
        (await get(`/budgets/impact?categoryId=${categories.body[0].id}&amount=500`)).body,
      );
      matches(StoicBalance, (await get('/budgets/stoic-balance')).body);
      matches(PlanStreak, (await get('/budgets/plan-streak')).body);
    });

    it('GET a sent invoice through its public link', async () => {
      const [row] = await dataSource.query(
        'SELECT share_token FROM invoices WHERE workspace_id = $1 AND share_token IS NOT NULL LIMIT 1',
        [owner.workspaceId],
      );
      const view = await request(app.getHttpServer())
        .get(`/public/invoices/${row.share_token}`)
        .expect(200);
      matches(PublicInvoiceView, view.body);
      expect(view.body.lines.length).toBeGreaterThan(0);
    });

    it('GET the cash-flow map and the spend flow', async () => {
      // Reports count reviewed rows only; the manual expense is still waiting.
      await dataSource.query(
        'UPDATE transactions SET is_verified = true WHERE workspace_id = $1',
        [owner.workspaceId],
      );
      matches(CashFlowMap, (await get('/reports/cash-flow-map')).body);
      const flow = await get('/reports/spend-flow?type=expense');
      matches(SpendFlow, flow.body);
      expect(flow.body.nodes.length).toBeGreaterThan(0);
      const byTag = await get('/reports/spend-flow?type=expense&groupBy=tag');
      matches(SpendFlow, byTag.body);
      expect(byTag.body.nodes.some((node: { kind: string }) => node.kind === 'tag')).toBe(true);
    });

    it('GET the Top tables, with rows, a drill-down and a comparison', async () => {
      const range = `dateFrom=2000-01-01&dateTo=2100-01-01`;
      for (const groupBy of ['category', 'payee', 'statement']) {
        const table = await get(`/reports/top-leaderboard?groupBy=${groupBy}&type=expense&${range}`);
        matches(TopLeaderboard, table.body);
        expect(table.body.rows.length).toBeGreaterThan(0);
        expect(table.body.totals.total).toBeGreaterThan(0);
      }
      // By tag: the rows the spend-flow By tag test above finds tagged.
      const byTag = await get(`/reports/top-leaderboard?groupBy=tag&type=expense&${range}`);
      matches(TopLeaderboard, byTag.body);
      expect(byTag.body.groupBy).toBe('tag');
      expect(byTag.body.rows.length).toBeGreaterThan(0);
      const first = (
        await get(`/reports/top-leaderboard?groupBy=payee&type=expense&${range}`)
      ).body.rows[0];
      const drill = await get(
        `/reports/top-leaderboard?groupBy=payee&type=expense&${range}&rowId=${encodeURIComponent(first.id)}`,
      );
      matches(TopLeaderboard, drill.body);
      expect(drill.body.records.length).toBeGreaterThan(0);
      // A period with spending in it and one before it: the answer carries the change.
      const month = await get('/reports/top-leaderboard?groupBy=category&type=expense&dateFrom=2000-01-01&dateTo=2100-01-01');
      expect(month.body.comparison).not.toBeNull();
      const none = await get('/reports/top-leaderboard?groupBy=category&type=income&dateFrom=1990-01-01&dateTo=1990-01-31');
      matches(TopLeaderboard, none.body);
      expect(none.body.count).toBe(0);
    });

    it('GET /search and /search/recent', async () => {
      const found = await get('/search?q=Contract');
      matches(SearchResponse, found.body);
      expect(found.body.results.length).toBeGreaterThan(0);
      // A found row carries its day and amount, so the contract is checked with them in it.
      expect(
        found.body.results.some((hit: { transaction: unknown }) => hit.transaction !== null),
      ).toBe(true);
      matches(SearchResponse, (await get('/search/recent')).body);
    });

    it('GET transfer and reimbursement candidates and the duplicate groups', async () => {
      // An expense, so the incoming copy of it below has something to pay back.
      const transactionId = (await get('/transactions')).body.data.find(
        (row: { transactionType: string; transferPairId: string | null }) =>
          row.transactionType === 'expense' && row.transferPairId === null,
      ).id;
      matches(
        TransactionCandidates,
        (await get(`/transactions/${transactionId}/transfer-candidates`)).body,
      );
      // Only an incoming row can be a reimbursement: book one next to the expense.
      const repository = dataSource.getRepository(Transaction);
      const { id: _id, createdAt: _c, updatedAt: _u, fingerprint: _f, ...expense } =
        await repository.findOneByOrFail({ id: transactionId });
      const income = await repository.save({
        ...expense,
        transactionType: TransactionType.INCOME,
        debit: null,
        credit: 42.5,
        counterpartyName: 'Contract refund',
      });
      const repaying = (await get(`/transactions/${income.id}/reimbursement-candidates`)).body;
      matches(ReimbursementCandidates, repaying);
      expect(repaying.data.length).toBeGreaterThan(0);
      // The same expense booked twice (manual entry refuses it, an import would not).
      await repository.save({ ...expense, counterpartyName: expense.counterpartyName });
      const duplicates = await get('/transactions/duplicates/detect');
      matches(DuplicateGroups, duplicates.body);
      expect(duplicates.body.groups.length).toBeGreaterThan(0);
    });

    it('GET the bank feed connections', async () => {
      matches(BankSyncConnectionList, (await get('/integrations/bank-sync/connections')).body);
    });
  });

  describe('mutation responses the app reads', () => {
    const call = (method: 'post' | 'put' | 'patch' | 'delete', url: string, body?: object) => {
      const req = request(app.getHttpServer())
        [method](url)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId);
      return body ? req.send(body) : req;
    };

    it('a bank text message booked and one skipped', async () => {
      const text = [
        'Rs.450.00 debited from A/c XX0001 on 29-11-26 at ACME Store',
        'OTP for txn of Rs 1.00 at ACME Store is 482913',
      ].join('\n\n');
      const res = await call('post', '/statements/sms', { text }).expect(201);
      matches(SmsTransactions, res.body);
      expect(res.body.created).toHaveLength(1);
      expect(res.body.skipped).toEqual([{ index: 1, reason: 'otp' }]);
    });

    it('settings, storage and tags', async () => {
      const transactionId = (await get('/transactions')).body.data[0].id;
      matches(
        BusinessProfileResponse,
        (await call('put', '/business-profile', { phone: '+49 30 1234' }).expect(200)).body,
      );
      matches(
        BackupConfiguration,
        (await call('put', '/backups/config', { destinationKind: 'local', retentionCount: 5 }).expect(200))
          .body,
      );
      const tag = await call('post', '/storage/tags', { name: 'Mutation tag' }).expect(201);
      matches(StorageTag, tag.body);
      matches(
        StorageTag,
        (await call('patch', `/storage/tags/${tag.body.id}`, { color: '#ff0000' }).expect(200)).body,
      );
      const folder = await call('post', '/storage/folders', { name: 'Mutation folder' }).expect(201);
      matches(StorageFolder, folder.body);
      matches(
        StorageFolder,
        (await call('patch', `/storage/folders/${folder.body.id}`, { name: 'Renamed' }).expect(200)).body,
      );
      matches(StorageViewItem, (await call('post', '/storage/views', { name: 'Mutation view' }).expect(201)).body);
      matches(
        StorageTagList,
        (await call('put', `/transactions/${transactionId}/tags`, { tagIds: [tag.body.id] }).expect(200)).body,
      );
      // The selection bar: a second tag and a comment, added to what the row has.
      const second = await call('post', '/storage/tags', { name: 'Bulk tag' }).expect(201);
      const annotated = await call('post', '/transactions/bulk-annotate', {
        ids: [transactionId],
        addTagIds: [second.body.id],
        note: 'Checked by Member One',
      }).expect(200);
      matches(BulkAnnotateResult, annotated.body);
      expect(annotated.body).toEqual({ updated: 1, skippedPrivate: 0, skippedTooLong: 0 });
    });

    it('the Tags page: create, edit and delete a tag, and tag a receipt', async () => {
      const created = await call('post', '/tags', {
        name: 'Page tag',
        description: 'A weekend away',
        tagDate: '2026-08-15',
      }).expect(201);
      matches(StorageTag, created.body);
      expect(created.body).toMatchObject({ description: 'A weekend away', tagDate: '2026-08-15' });
      const edited = await call('patch', `/tags/${created.body.id}`, {
        description: null,
        color: '#0ea5e9',
      }).expect(200);
      matches(StorageTag, edited.body);
      expect(edited.body).toMatchObject({ name: 'Page tag', description: null, color: '#0ea5e9' });

      const receiptId = (await get('/receipts')).body.data[0].id;
      const kept = (await get(`/receipts/${receiptId}/tags`)).body.map((tag: { id: string }) => tag.id);
      const tagged = await call('put', `/receipts/${receiptId}/tags`, {
        tagIds: [...kept, created.body.id],
      }).expect(200);
      matches(StorageTagList, tagged.body);
      expect(tagged.body.map((tag: { id: string }) => tag.id)).toContain(created.body.id);

      // Deleting the tag takes it off the receipt and leaves the others.
      await call('delete', `/tags/${created.body.id}`).expect(200);
      const after = (await get(`/receipts/${receiptId}/tags`)).body.map((tag: { id: string }) => tag.id);
      expect(after.sort()).toEqual([...kept].sort());
    });

    it('clients, invoice settings and payables, money as decimal strings', async () => {
      const client = await call('post', '/clients', { name: 'Mutation Client', currency: 'USD' }).expect(201);
      matches(Client, client.body);
      matches(Client, (await call('put', `/clients/${client.body.id}`, { taxId: 'DE123' }).expect(200)).body);
      matches(InvoiceSettings, (await call('put', '/invoices/settings', { paymentTermsDays: 21 }).expect(200)).body);
      const payable = await call('post', '/payables', {
        vendor: 'Mutation Vendor',
        amount: 50,
        currency: 'USD',
        dueDate: '2026-12-01',
      }).expect(201);
      matches(Payable, payable.body);
      expect(payable.body.amount).toBe('50.00');
      const paid = await call('post', `/payables/${payable.body.id}/payments`, {
        amount: 10,
        paidOn: '2026-10-01',
      }).expect(201);
      matches(Payable, paid.body);
      expect(paid.body.paidAmount).toBe('10.00');
      matches(Payable, (await call('put', `/payables/${payable.body.id}`, { comment: 'Edited' }).expect(200)).body);
      const payments = await get(`/payables/${payable.body.id}/payments`);
      matches(
        Payable,
        (await call('delete', `/payables/${payable.body.id}/payments/${payments.body[0].id}`).expect(200))
          .body,
      );
      const bill = await call('post', '/payables', {
        vendor: 'Allocation Vendor',
        amount: 30,
        currency: 'USD',
        dueDate: '2026-12-01',
      }).expect(201);
      // A row of its own: earlier tests pair the shared expense already.
      const expenses = await get('/categories?type=expense');
      const own = await request(app.getHttpServer())
        .post('/statements/manual-expense')
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .field('amount', '19.00')
        .field('currency', 'EUR')
        .field('merchant', 'Allocation Supplies')
        .field('categoryId', expenses.body[0].id)
        .field('date', new Date().toISOString().slice(0, 10))
        .expect(201);
      const transactionId = (await get(`/transactions?statementId=${own.body.id}`)).body.data[0].id;
      const allocated = await call('post', '/payables/allocate', {
        transactionId,
        allocations: [{ payableId: bill.body.id, amount: 30 }],
      }).expect(201);
      matches(PayableList, allocated.body);
      matches(Payable, (await call('put', `/payables/${payable.body.id}/mark-paid`, {}).expect(200)).body);
      matches(Payable, (await call('put', `/payables/${payable.body.id}/archive`, {}).expect(200)).body);
    });

    it('ledger accounts and the life of an entry', async () => {
      const account = await call('post', '/ledger/accounts', {
        code: 'MUTATION-1',
        name: 'Mutation asset',
        accountType: 'asset',
      }).expect(201);
      matches(LedgerAccount, account.body);
      const accounts = await get('/ledger/accounts');
      const other = accounts.body.find(
        (candidate: { isPostable: boolean; id: string }) =>
          candidate.isPostable && candidate.id !== account.body.id,
      );
      const entry = await call('post', '/ledger/entries', {
        entryDate: '2026-10-01',
        memo: 'Mutation',
        lines: [
          { accountId: account.body.id, side: 'debit', amount: '10.00' },
          { accountId: other.id, side: 'credit', amount: '10.00' },
        ],
      }).expect(201);
      matches(JournalEntryDetail, entry.body);
      const id = entry.body.id;
      matches(JournalEntryDetail, (await call('patch', `/ledger/entries/${id}`, { memo: 'Edited' }).expect(200)).body);
      matches(JournalEntryDetail, (await call('post', `/ledger/entries/${id}/post`, {}).expect(200)).body);
      matches(JournalEntryDetail, (await call('post', `/ledger/entries/${id}/reverse`, {}).expect(200)).body);
    });

    it('tax rates, custom tables, goals, workspaces, the profile and receipt locations', async () => {
      matches(TaxRateItem, (await call('post', '/tax-rates', { name: 'Mutation 5%', rate: 5 }).expect(201)).body);
      const table = await call('post', '/custom-tables', { name: 'Mutation table' }).expect(201);
      matches(CreatedCustomTable, table.body);
      const column = await call('post', `/custom-tables/${table.body.id}/columns`, {
        title: 'Amount',
        type: 'number',
      }).expect(201);
      matches(CustomTableColumnItem, column.body);
      const row = await call('post', `/custom-tables/${table.body.id}/rows`, {
        data: { [column.body.key]: 1 },
      }).expect(201);
      matches(CustomTableRowItem, row.body);
      matches(
        CustomTableRowItem,
        (
          await call('patch', `/custom-tables/${table.body.id}/rows/${row.body.id}`, {
            data: { [column.body.key]: 2 },
          }).expect(200)
        ).body,
      );
      matches(GoalWithProgress, (await call('post', '/goals', { name: 'Mutation goal', targetAmount: 100 }).expect(201)).body);
      matches(WorkspaceSummary, (await call('post', '/workspaces', { name: 'Mutation workspace' }).expect(201)).body);
      matches(WorkspaceSummary, (await call('post', '/workspaces/demo', { name: 'Demo' }).expect(201)).body);
      matches(WorkspaceSummary, (await call('post', '/workspaces/demo', { name: 'Demo' }).expect(200)).body);
      const profile = await call('patch', '/users/me/preferences', { name: 'Contracts Owner' }).expect(200);
      matches(UserUpdateResponse, profile.body);
      for (const field of ['passwordHash', 'tokenVersion', 'isActive']) {
        expect(profile.body.user).not.toHaveProperty(field);
      }
      const receiptId = (await get('/receipts')).body.data[0].id;
      matches(
        ReceiptRecordUpdate,
        (await call('patch', `/receipts/${receiptId}/location`, { latitude: 52.52, longitude: 13.4 }).expect(200))
          .body,
      );
      matches(ReceiptRecordUpdate, (await call('delete', `/receipts/${receiptId}/location`).expect(200)).body);

      const booked = (await get('/receipts')).body.data.find(
        (receipt: { transactionId: string | null }) => receipt.transactionId,
      );
      const rate = (await get('/tax-rates')).body.find(
        (candidate: { name: string }) => candidate.name === 'Mutation 5%',
      );
      matches(ReceiptTax, (await get(`/receipts/${booked.id}/tax`)).body);
      const picked = await call('put', `/receipts/${booked.id}/tax`, { taxRateId: rate.id }).expect(200);
      matches(ReceiptTax, picked.body);
      expect(picked.body).toMatchObject({ taxRateId: rate.id, taxSource: 'manual' });
      expect(picked.body.taxAmount).not.toBeNull();
      const automatic = await call('put', `/receipts/${booked.id}/tax`, { taxRateId: null }).expect(200);
      matches(ReceiptTax, automatic.body);
      expect(automatic.body.taxSource).not.toBe('manual');
    });
    it('registration and login, which reopens the last workspace', async () => {
      const newcomer = `contracts-newcomer-${Date.now()}@example.com`;
      const registered = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: newcomer, password: 'Test123!@#', name: 'Newcomer' })
        .expect(201);
      matches(RegisterResponse, registered.body);
      await deleteUserByEmail(dataSource, newcomer);

      const other = await call('post', '/workspaces', { name: 'Last opened' }).expect(201);
      await call('post', `/workspaces/${other.body.id}/switch`).expect(200);
      const login = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password: 'Test123!@#' })
        .expect(200);
      matches(LoginResponse, login.body);
      expect(login.body.user.lastWorkspaceId).toBe(other.body.id);
    });
  });

  describe('action responses the app reads', () => {
    // Actions answer 200 or 201 by their own convention: any success will do.
    const succeeded = (res: request.Response) => {
      if (res.status >= 300) {
        throw new Error(`${res.status} ${JSON.stringify(res.body)}`);
      }
    };
    const call = (method: 'post' | 'patch', url: string, body?: object) => {
      const req = request(app.getHttpServer())
        [method](url)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId);
      return body ? req.send(body) : req;
    };

    it('two-factor setup, enable and new recovery codes', async () => {
      const second = `contracts-2fa-${Date.now()}@example.com`;
      const account = await registerAccount(app, second, 'Second factor');
      const as = (url: string, body: object) =>
        request(app.getHttpServer())
          .post(url)
          .set('Authorization', `Bearer ${account.token}`)
          .set('x-workspace-id', account.workspaceId)
          .send(body);
      const setup = await as('/auth/2fa/setup', { password: 'Test123!@#' }).expect(succeeded);
      matches(TwoFactorSetup, setup.body);
      const enabled = await as('/auth/2fa/enable', {
        code: generateSync({ secret: setup.body.secret }),
      }).expect(succeeded);
      matches(RecoveryCodes, enabled.body);
      matches(
        RecoveryCodes,
        (await as('/auth/2fa/recovery-codes', { password: 'Test123!@#' }).expect(succeeded)).body,
      );
      await deleteUserByEmail(dataSource, second);
    });

    it('report and table previews, tables from a source', async () => {
      matches(
        ReportPreview,
        (
          await call('post', '/reports/preview', {
            templateId: 'pnl',
            dateFrom: '2026-01-01',
            dateTo: '2026-12-31',
            format: 'pdf',
          }).expect(succeeded)
        ).body,
      );
      // The three newer templates go through other builders, so each is read
      // through the contract too, in a language other than English.
      for (const templateId of ['category-by-month', 'budget-vs-actual', 'investment-holdings']) {
        matches(
          ReportPreview,
          (
            await call('post', '/reports/preview', {
              templateId,
              dateFrom: '2026-01-01',
              dateTo: '2026-12-31',
              format: 'pdf',
              locale: 'de',
            }).expect(succeeded)
          ).body,
        );
        await call('post', '/reports/generate', {
          templateId,
          dateFrom: '2026-01-01',
          dateTo: '2026-12-31',
          format: 'pdf',
        }).expect(succeeded);
      }
      matches(
        SourcePreview,
        (await call('post', '/custom-tables/source-preview', { kind: 'transactions' }).expect(succeeded)).body,
      );
      const created = await call('post', '/custom-tables/from-source', {
        kind: 'transactions',
        name: 'From source',
      }).expect(succeeded);
      matches(CreatedFromSource, created.body);
      matches(
        RefreshedFromSource,
        (await call('post', `/custom-tables/${created.body.tableId}/refresh-from-source`).expect(succeeded)).body,
      );
      matches(
        FormulaPreview,
        (
          await call('post', `/custom-tables/${created.body.tableId}/formula-preview`, {
            expression: '1 + 2',
          }).expect(succeeded)
        ).body,
      );
    });

    it('review approvals, notes and goal contributions', async () => {
      const rows = await get('/transactions');
      matches(
        ReviewApproved,
        (await call('post', '/review-inbox/transactions/approve', { ids: [rows.body.data[0].id] }).expect(succeeded))
          .body,
      );
      const statementId = (await get('/storage/files')).body[0].id;
      matches(
        StatementApproved,
        (await call('post', `/review-inbox/statements/${statementId}/approve`).expect(succeeded)).body,
      );
      const note = await call('post', '/notes', {
        entityType: 'transaction',
        entityId: rows.body.data[0].id,
        body: 'Checked',
      }).expect(succeeded);
      matches(NoteItem, note.body);
      matches(NoteItem, (await call('patch', `/notes/${note.body.id}`, { resolved: true }).expect(succeeded)).body);
      matches(
        NoteCounts,
        (
          await call('post', '/notes/counts', {
            entityType: 'transaction',
            entityIds: [rows.body.data[0].id],
          }).expect(succeeded)
        ).body,
      );
      const goal = await call('post', '/goals', { name: 'Contribution goal', targetAmount: 100 }).expect(succeeded);
      matches(
        GoalDetail,
        (await call('post', `/goals/${goal.body.id}/contributions`, { amount: 25 }).expect(succeeded)).body,
      );
    });

    it('imports, a webhook endpoint, a chat, an invoice and semantic search', async () => {
      matches(
        ImportSuggestion,
        (
          await call('post', '/entity-imports/suggest', {
            headers: ['Vendor', 'Amount', 'Due'],
            samples: [['Office rent', '1200', '2026-11-01']],
          }).expect(succeeded)
        ).body,
      );
      matches(
        EntityImportResult,
        (
          await call('post', '/entity-imports', {
            target: 'payables',
            mapping: { vendor: 0, amount: 1, dueDate: 2 },
            rows: [['Office rent', '1200', '2026-11-01']],
            dryRun: true,
          }).expect(succeeded)
        ).body,
      );
      // A made-up Revolut account statement as the wizard's table of trades.
      const broker = await request(app.getHttpServer())
        .post('/entity-imports/broker-statement')
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .attach('file', path.join(__dirname, '../fixtures/parsing/revolut-trading-made-up.pdf'))
        .expect(succeeded);
      expect(broker.body.rows.length).toBeGreaterThan(1);
      expect(broker.body.checks.length).toBeGreaterThan(0);
      matches(BrokerStatementTable, broker.body);
      // The same file uploaded as a bank statement is refused with a pointer to the trades import.
      const refused = await request(app.getHttpServer())
        .post('/statements/upload')
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .attach('files', path.join(__dirname, '../fixtures/parsing/revolut-trading-made-up.pdf'))
        .expect(400);
      expect(refused.body.error?.code).toBe('STATEMENT_IS_BROKER_REPORT');
      matches(
        CreatedWebhookEndpoint,
        (await call('post', '/webhook-endpoints', { name: 'Action endpoint' }).expect(succeeded)).body,
      );
      const clients = await get('/clients');
      // A write answers with the bare row; the page reads the invoice back whole.
      const invoice = await call('post', '/invoices', {
            clientId: clients.body[0].id,
            currency: 'USD',
            issueDate: '2026-10-01',
            dueDate: '2026-10-31',
            lineItems: [{ description: 'Consulting', quantity: 1, unitPrice: 100 }],
          }).expect(succeeded);
      matches(InvoiceCreated, invoice.body);
      matches(XRechnungCheck, (await get(`/invoices/${invoice.body.id}/xrechnung/check`)).body);
    });
  });

  describe('answers the strict api client reads', () => {
    // Actions answer 200 or 201 by their own convention: any success will do.
    const succeeded = (res: request.Response) => {
      if (res.status >= 300) {
        throw new Error(`${res.status} ${JSON.stringify(res.body)}`);
      }
    };
    const call = (method: 'post' | 'patch' | 'put' | 'delete', url: string, body?: object) => {
      const req = request(app.getHttpServer())
        [method](url)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId);
      return body ? req.send(body) : req;
    };
    // A 1x1 transparent PNG.
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
      'base64',
    );

    it('GET /statements and /transactions as pages, with the parser notes typed', async () => {
      const statements = await get('/statements?page=1&limit=50');
      matches(StatementListPage, statements.body);
      expect(statements.body.data.length).toBeGreaterThan(0);
      const manual = statements.body.data.find(
        (row: { parsingDetails: { importPreview?: { source?: string } } | null }) =>
          row.parsingDetails?.importPreview?.source === 'manual-expense',
      );
      expect(manual).toBeDefined();
      const transactions = await get('/transactions?page=1&limit=50');
      matches(TransactionListPage, transactions.body);
      expect(transactions.body.data[0]).toHaveProperty('statementId');
      // The statement editor groups its rows by this payee.
      expect(
        transactions.body.data.some((row: { payee?: { name?: string } | null }) => row.payee?.name),
      ).toBe(true);
      const ledger = await get('/transactions?page=1&limit=50&running_balance=1');
      matches(TransactionListPage, ledger.body);
      expect(ledger.body.data[0]).toHaveProperty('runningBalance');
      const overview = await get('/transactions/overview');
      matches(TransactionsOverview, overview.body);
      expect(overview.body.months).toHaveLength(12);
    });

    it("never hands out server paths or other members' account rows", async () => {
      const internal = ['filePath', 'fileHash'];
      const account = ['tokenVersion', 'telegramChatId', 'lastLogin', 'isActive'];
      const statements = await get('/statements?page=1&limit=50');
      for (const row of statements.body.data) {
        for (const key of internal) expect(row).not.toHaveProperty(key);
        for (const key of account) expect(row.user ?? {}).not.toHaveProperty(key);
      }
      const statementId = statements.body.data[0].id;
      const one = await get(`/statements/${statementId}`);
      for (const key of internal) expect(one.body).not.toHaveProperty(key);
      const files = await get('/storage/files');
      for (const row of files.body) {
        for (const key of internal) expect(row).not.toHaveProperty(key);
      }
      const details = await get(`/storage/files/${files.body[0].id}`);
      for (const key of internal) expect(details.body.statement).not.toHaveProperty(key);
      for (const permission of details.body.permissions) {
        for (const key of account) expect(permission.user).not.toHaveProperty(key);
      }
      const audit = await get('/audit-events?limit=50');
      expect(audit.body.data.length).toBeGreaterThan(0);
      // The trail names its actor by id and label, and draws them by name, e-mail
      // and photo as the account menu does; the rest of the account row stays home.
      for (const event of audit.body.data) {
        if (event.actor) {
          expect(Object.keys(event.actor).sort()).toEqual(['avatarUrl', 'email', 'name']);
        }
      }
      expect(audit.body.data.some((event: { actor?: unknown }) => event.actor)).toBe(true);
      const history = await get('/reports/history');
      for (const row of history.body) {
        for (const key of internal) expect(row).not.toHaveProperty(key);
      }
      // The link the storage block above made, with its password.
      const [link] = await dataSource.query(
        "SELECT token FROM shared_links WHERE status = 'active' LIMIT 1",
      );
      const shared = await request(app.getHttpServer())
        .get(`/storage/shared/${link.token}`)
        .set('x-share-password', 'contract-share')
        .expect(200);
      expect(Object.keys(shared.body.statement).sort()).toEqual([
        'accountNumber',
        'bankName',
        'fileName',
        'fileSize',
      ]);
    });

    it('decodes query strings as the DTOs did', async () => {
      const status = (url: string) =>
        request(app.getHttpServer())
          .get(url)
          .set('Authorization', `Bearer ${owner.token}`)
          .set('x-workspace-id', owner.workspaceId)
          .then(res => res.status);
      // An empty value is absent; numbers, booleans and lists arrive as strings.
      expect(await status('/statements?page=&limit=5&approved=true&statuses=completed,error')).toBe(200);
      expect(await status('/statements?statuses=completed&statuses=error')).toBe(200);
      // Unknown keys and values out of range are refused, as forbidNonWhitelisted had it.
      expect(await status('/statements?sortBy=date')).toBe(400);
      expect(await status('/payees?limit=500')).toBe(400);
      expect(await status('/review-inbox?kind=nonsense')).toBe(400);
      expect(await status('/view-preferences/nonsense')).toBe(400);
    });

    it('the setup progress, view preferences, the welcome tutorial, page hints and the changelog marker', async () => {
      matches(SetupProgress, (await get('/dashboard/setup-progress')).body);
      matches(ViewPreferenceState, (await get('/view-preferences/transactions')).body);
      await call('put', '/view-preferences/transactions', { state: { owner: 'me' } }).expect(
        succeeded,
      );
      const saved = await get('/view-preferences/transactions');
      matches(ViewPreferenceState, saved.body);
      expect(saved.body.state).toEqual({ owner: 'me' });
      const seen = await call('post', '/users/me/welcome-tutorial').expect(succeeded);
      matches(WelcomeTutorialSeen, seen.body);
      expect(seen.body.welcomeTutorialSeenAt).toEqual(expect.any(String));
      const hints = await call('post', '/users/me/page-hints', { page: 'budgets', version: 1 }).expect(
        succeeded,
      );
      matches(PageHintsSeen, hints.body);
      expect(hints.body.pageHintsSeen).toEqual({ budgets: 1 });
      const reset = await call('delete', '/users/me/page-hints').expect(succeeded);
      matches(PageHintsSeen, reset.body);
      expect(reset.body.pageHintsSeen).toEqual({});
      const changelog = await call('post', '/users/me/changelog-seen', {
        id: 'changelog-2099-01-01-abc1234',
        date: '2099-01-01T00:00:00.000Z',
      }).expect(succeeded);
      matches(ChangelogSeen, changelog.body);
      expect(changelog.body).toEqual({
        changelogSeenId: 'changelog-2099-01-01-abc1234',
        changelogSeenAt: '2099-01-01T00:00:00.000Z',
      });
      const me = await get('/auth/me');
      matches(CurrentUser, me.body);
      expect(me.body.changelogSeenId).toBe('changelog-2099-01-01-abc1234');
    });

    it('branches, category usage, an uploaded icon and a file category', async () => {
      matches(BranchList, (await get('/branches')).body);
      const usage = await get('/categories/usage/counts');
      matches(CategoryUsageCounts, usage.body);
      const used = Object.values(
        usage.body as Record<string, { transactions: number; lastUsedAt: string | null }>,
      ).filter(entry => entry.transactions > 0);
      expect(used.length).toBeGreaterThan(0);
      for (const entry of used) {
        expect(entry.lastUsedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }
      const icon = await request(app.getHttpServer())
        .post('/data-entry/custom-fields/icon')
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .attach('icon', png, { filename: 'icon.png', contentType: 'image/png' })
        .expect(succeeded);
      matches(UploadedIcon, icon.body);
      const statementId = (await get('/storage/files')).body[0].id;
      const categories = await get('/categories?type=expense');
      const moved = await call('patch', `/storage/files/${statementId}/category`, {
        categoryId: categories.body[0].id,
      }).expect(succeeded);
      matches(FileCategoryUpdate, moved.body);
      expect(moved.body.category.id).toBe(categories.body[0].id);
      expect(moved.body).not.toHaveProperty('filePath');
    });

    it("the caller's language in a workspace, then in the workspace list", async () => {
      const chosen = 'uk';
      const saved = await call('put', `/workspaces/${owner.workspaceId}/locale`, {
        locale: chosen,
      }).expect(succeeded);
      matches(WorkspaceMemberLocale, saved.body);
      expect(saved.body.locale).toBe(chosen);
      const listed = await get('/workspaces');
      matches(WorkspaceList, listed.body);
      const own = listed.body.find((w: { id: string }) => w.id === owner.workspaceId);
      expect(own.memberLocale).toBe(chosen);
      await call('put', `/workspaces/${owner.workspaceId}/locale`, { locale: 'xx' }).expect(400);
    });

    it('the business logo, a workspace favourite and the custom-tables report', async () => {
      const logo = await request(app.getHttpServer())
        .post('/business-profile/logo')
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .attach('logo', png, { filename: 'logo.png', contentType: 'image/png' })
        .expect(succeeded);
      matches(BusinessProfileLogo, logo.body);
      matches(
        WorkspaceFavorite,
        (await call('patch', `/workspaces/${owner.workspaceId}/favorite`).expect(succeeded)).body,
      );
      const report = await call('post', '/reports/custom-tables/report', { days: 365 }).expect(
        succeeded,
      );
      matches(CustomTablesReport, report.body);
      matches(
        CustomTablesReportDrillDown,
        (
          await call('post', '/reports/custom-tables/report/drill-down', {
            counterparty: 'Contract Coffee',
            days: 365,
          }).expect(succeeded)
        ).body,
      );
    });

    it('rows added in a batch, an integration status and the ledger revaluation', async () => {
      const tables = await get('/custom-tables');
      const tableId = tables.body.items[0].id;
      const batch = await call('post', `/custom-tables/${tableId}/rows/batch`, {
        rows: [{ data: {} }, { data: {} }],
      }).expect(succeeded);
      matches(CustomTableRowBatch, batch.body);
      expect(batch.body.rows).toHaveLength(2);
      matches(IntegrationConnection, (await get('/integrations/imap/status')).body);
      // The rows booked above reach the ledger in the background; a revaluation waits for them.
      for (let attempt = 0; attempt < 60; attempt++) {
        if ((await get('/ledger/integrity')).body.upToDate) break;
        await new Promise(resolve => setTimeout(resolve, 500));
      }
      const today = new Date().toISOString().slice(0, 10);
      matches(
        RevaluationResult,
        (await call('post', '/ledger/revaluations', { date: today }).expect(succeeded)).body,
      );
    }, 60_000);

    it('a payee renamed, set on a transaction, and the duplicates marked', async () => {
      const rows = (await get('/transactions')).body.data;
      const transactionId = rows[0].id;
      const set = await call('put', `/transactions/${transactionId}/payee`, {
        name: 'Contract Payee',
      }).expect(succeeded);
      matches(TransactionPayeeResult, set.body);
      const renamed = await call('patch', `/payees/${set.body.payee.id}`, {
        name: 'Contract Payee Renamed',
      }).expect(succeeded);
      matches(PayeeRecord, renamed.body);
      const marked = await call('post', '/transactions/duplicates/mark', {
        groups: [{ masterId: transactionId, duplicateIds: [rows[1].id] }],
      }).expect(succeeded);
      matches(DuplicatesMarked, marked.body);
    });

    it('a receipt edited, its place settled, and an upload', async () => {
      const [receipt] = await dataSource.query(
        'SELECT id FROM receipts WHERE workspace_id = $1 LIMIT 1',
        [owner.workspaceId],
      );
      const statementId = (await get('/storage/files')).body[0].id;
      const edited = await call('patch', `/receipts/${receipt.id}`, {
        parsedData: { vendor: 'Contract Market' },
      }).expect(succeeded);
      matches(ReceiptRecordUpdate, edited.body);
      // A place the user picked is settled: no lookup, and nothing to ask.
      await dataSource.query(
        "UPDATE receipts SET statement_id = $2, location_source = 'manual', location_lat = 52.52, location_lng = 13.4 WHERE id = $1",
        [receipt.id, statementId],
      );
      const suggestions = await call('post', '/receipts/place-suggestions', {
        statementId,
        latitude: 52.52,
        longitude: 13.4,
        accuracy: 20,
      }).expect(succeeded);
      matches(PlaceSuggestions, suggestions.body);
      expect(suggestions.body).toEqual({ needed: false });
      const upload = await request(app.getHttpServer())
        .post('/receipts/upload')
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .attach('files', png, { filename: 'receipt.png', contentType: 'image/png' })
        .expect(succeeded);
      matches(ReceiptUploadResult, upload.body);
    }, 60_000);

    it('the audit trail of an edited category, and its rollback', async () => {
      const created = await call('post', '/categories', {
        name: 'Audited',
        type: 'expense',
      }).expect(succeeded);
      await call('put', `/categories/${created.body.id}`, { name: 'Audited again' });
      const page = await get('/audit-events?limit=20');
      matches(AuditEventPage, page.body);
      const history = await get(`/audit-events/entity/category/${created.body.id}`);
      matches(AuditEventList, history.body);
      expect(history.body.length).toBeGreaterThan(0);
      const rollback = await call('post', `/audit-events/${history.body[0].id}/rollback`).expect(
        succeeded,
      );
      matches(AuditRollbackResult, rollback.body);
    });

    it('a backup downloaded, previewed and restored', async () => {
      // The ledger, VAT and tax settings travel with the backup.
      const [jurisdiction] = await dataSource.query('SELECT id FROM tax_jurisdictions LIMIT 1');
      const taxBefore = await dataSource.query(
        'SELECT ledger_base_currency, vat_status, tax_jurisdiction_id FROM workspaces WHERE id = $1',
        [owner.workspaceId],
      );
      await dataSource.query(
        `UPDATE workspaces SET ledger_base_currency = 'EUR', vat_status = 'small_business',
           tax_jurisdiction_id = $2 WHERE id = $1`,
        [owner.workspaceId, jurisdiction?.id ?? null],
      );
      const run = await call('post', '/backups/runs').expect(succeeded);
      const archive = await request(app.getHttpServer())
        .get(`/backups/runs/${run.body.id}/download`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('x-workspace-id', owner.workspaceId)
        .buffer(true)
        .parse((res, done) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () => done(null, Buffer.concat(chunks)));
        })
        .expect(200);
      const upload = (url: string) =>
        request(app.getHttpServer())
          .post(url)
          .set('Authorization', `Bearer ${owner.token}`)
          .set('x-workspace-id', owner.workspaceId)
          .field('password', 'contract-backup-pass')
          .attach('file', archive.body as Buffer, { filename: 'backup.seneca' });
      const preview = await upload('/backups/import/preview').expect(succeeded);
      matches(BackupImportPreview, preview.body);
      const restored = await upload(`/backups/imports/${preview.body.importId}/restore`).expect(
        succeeded,
      );
      matches(BackupRestoreResult, restored.body);
      const [tax] = await dataSource.query(
        'SELECT ledger_base_currency, vat_status, tax_jurisdiction_id FROM workspaces WHERE id = $1',
        [restored.body.workspaceId],
      );
      expect(tax).toEqual({
        ledger_base_currency: 'EUR',
        vat_status: 'small_business',
        tax_jurisdiction_id: jurisdiction?.id ?? null,
      });
      await dataSource.query(
        'UPDATE workspaces SET ledger_base_currency = $2, vat_status = $3, tax_jurisdiction_id = $4 WHERE id = $1',
        [
          owner.workspaceId,
          taxBefore[0].ledger_base_currency,
          taxBefore[0].vat_status,
          taxBefore[0].tax_jurisdiction_id,
        ],
      );
      // Rows with no workspace column of their own come back with their parents.
      const counts = async (workspaceId: string) => {
        const [row] = await dataSource.query(
          `SELECT
                   (SELECT count(*) FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id
                     WHERE e.workspace_id = $1 AND e.status <> 'draft')::int AS "bookedLines",
                   (SELECT count(*) FROM invoice_line_items l JOIN invoices i ON i.id = l.invoice_id
                     WHERE i.workspace_id = $1)::int AS "invoiceLines",
                   (SELECT count(*) FROM transaction_tags l JOIN transactions t ON t.id = l.transaction_id
                     WHERE t.workspace_id = $1)::int AS "transactionTags",
                   (SELECT count(*) FROM receipt_tags l JOIN receipts r ON r.id = l.receipt_id
                     WHERE r.workspace_id = $1)::int AS "receiptTags",
                   (SELECT count(*) FROM payable_tags l JOIN payables p ON p.id = l.payable_id
                     WHERE p.workspace_id = $1)::int AS "payableTags"`,
          [workspaceId],
        );
        return row;
      };
      const source = await counts(owner.workspaceId);
      expect(source.bookedLines).toBeGreaterThan(0);
      expect(source.invoiceLines).toBeGreaterThan(0);
      expect(source.receiptTags).toBeGreaterThan(0);
      expect(source.payableTags).toBeGreaterThan(0);
      expect(await counts(restored.body.workspaceId)).toEqual(source);
    }, 120_000);

    it('an invitation accepted, and the email and password changes', async () => {
      const inviteeEmail = `contracts-joiner-${Date.now()}@example.com`;
      const invitee = await registerAccount(app, inviteeEmail, 'Joiner');
      const invite = await call('post', `/workspaces/${owner.workspaceId}/invitations`, {
        email: inviteeEmail,
        role: 'member',
      }).expect(succeeded);
      const accepted = await request(app.getHttpServer())
        .post(`/workspaces/invitations/${invite.body.invitation.token}/accept`)
        .set('Authorization', `Bearer ${invitee.token}`)
        .expect(succeeded);
      matches(InvitationAccepted, accepted.body);
      const as = (url: string, body: object) =>
        request(app.getHttpServer())
          .patch(url)
          .set('Authorization', `Bearer ${invitee.token}`)
          .send(body);
      matches(
        EmailChangeRequested,
        (
          await as('/users/me/email', {
            email: `contracts-moved-${Date.now()}@example.com`,
            currentPassword: 'Test123!@#',
          }).expect(succeeded)
        ).body,
      );
      matches(
        MessageResult,
        (
          await as('/users/me/password', {
            currentPassword: 'Test123!@#',
            newPassword: 'Test456!@#x',
          }).expect(succeeded)
        ).body,
      );
      await deleteUserByEmail(dataSource, inviteeEmail);
    });
  });
});
