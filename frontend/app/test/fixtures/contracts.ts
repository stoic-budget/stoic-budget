import type {
  AdminSystemHealth,
  AuthUser,
  BudgetItem,
  CategoryItem,
  CategoryRef,
  CryptoHolding,
  CryptoSummary,
  CurrentUser,
  Insight,
  Payable,
  ReceiptRecord,
  StorageFileDetails,
  StorageTag,
  SubscriptionItem,
  SystemHealthCheck,
  SystemHealthQueue,
  TaxJurisdictionItem,
  TransactionListItem,
  WalletItem,
  WorkspaceDetail,
  WorkspaceMember,
  WorkspaceSummary,
} from '@/app/lib/contracts';

// Wire-format fixtures: outside production every API response is checked
// against its contract, so a mock has to look like what the backend sends.

const TIMESTAMP = '2026-01-01T00:00:00.000Z';

export function categoryItem(
  overrides: Partial<CategoryItem> & Pick<CategoryItem, 'id' | 'name'>,
): CategoryItem {
  return {
    workspaceId: 'workspace-1',
    userId: null,
    type: 'expense',
    parentId: null,
    isSystem: false,
    source: 'user',
    isEnabled: true,
    color: null,
    icon: null,
    stoicClass: null,
    helpsOthers: null,
    taxRelevant: false,
    createdAt: TIMESTAMP,
    updatedAt: TIMESTAMP,
    parent: null,
    children: [],
    ...overrides,
  };
}

/** A category as it is nested in another row (no parent or children). */
export function categoryRef(
  overrides: Partial<CategoryRef> & Pick<CategoryRef, 'id' | 'name'>,
): CategoryRef {
  const { parent: _parent, children: _children, ...category } = categoryItem(overrides);
  return category;
}

export function walletItem(
  overrides: Partial<WalletItem> & Pick<WalletItem, 'id' | 'name'>,
): WalletItem {
  return {
    workspaceId: 'workspace-1',
    userId: 'user-1',
    type: 'checking',
    accountNumber: null,
    bankName: null,
    currency: 'USD',
    initialBalance: '0.00',
    isActive: true,
    ownerMemberId: null,
    keepPrivate: false,
    includeInNetWorth: true,
    creditLimit: null,
    balance: 0,
    unconvertedCurrencies: [],
    transactionCount: 0,
    pendingReviewCount: 0,
    pendingReviewAmount: 0,
    lastActivityAt: null,
    reconciliation: null,
    balanceCheck: null,
    createdAt: TIMESTAMP,
    updatedAt: TIMESTAMP,
    ...overrides,
  };
}

export function budgetItem(
  overrides: Partial<BudgetItem> & Pick<BudgetItem, 'id' | 'name'>,
): BudgetItem {
  const category = overrides.category ?? categoryRef({ id: 'category-1', name: 'Groceries' });
  return {
    workspaceId: 'workspace-1',
    categoryId: category.id,
    category,
    limitAmount: '100.00',
    currency: 'USD',
    periodType: 'monthly',
    rolloverMode: 'none',
    currentPeriodStart: '2026-01-01',
    startsOn: null,
    endsOn: null,
    goalId: null,
    createdById: 'user-1',
    createdAt: TIMESTAMP,
    updatedAt: TIMESTAMP,
    spentAmount: 0,
    percentUsed: 0,
    availableAmount: 100,
    carriedAmount: 0,
    missing: [],
    isActive: true,
    periodStart: '2026-01-01',
    periodEnd: '2026-01-31',
    unconvertedSpending: [],
    beforeStartSpending: [],
    periodMoves: [],
    subscriptionReserve: { amount: 0, items: [] },
    ...overrides,
  };
}

export function cryptoHolding(
  overrides: Partial<CryptoHolding> & Pick<CryptoHolding, 'asset' | 'amount' | 'value'>,
): CryptoHolding {
  return {
    price: 0,
    avgCost: null,
    cost: null,
    unrealized: null,
    unrealizedPercent: null,
    realized: 0,
    basisIncomplete: false,
    ...overrides,
  };
}

export function cryptoSummary(overrides: Partial<CryptoSummary> = {}): CryptoSummary {
  return {
    currency: 'USD',
    portfolioValue: 0,
    income: 0,
    expense: 0,
    walletCount: 1,
    holdings: [],
    unpriced: [],
    cost: null,
    unrealized: null,
    realized: 0,
    portfolioChangeSinceYesterday: null,
    ...overrides,
  };
}

/** A `GET /subscriptions` row as the API sends it (money as decimal strings). */
export function subscriptionRow(
  overrides: Partial<SubscriptionItem> & Pick<SubscriptionItem, 'id' | 'vendorName'>,
): SubscriptionItem {
  return {
    workspaceId: 'workspace-1',
    vendorRaw: null,
    vendorDomain: null,
    amount: '10.00',
    currency: 'USD',
    frequency: 'monthly',
    status: 'active',
    ownerId: null,
    reviewAt: null,
    reviewStatus: 'current',
    riskStatus: 'none',
    cancellationReason: null,
    realizedAnnualSavings: '0.00',
    confidence: null,
    nextChargeDate: null,
    lastChargeDate: null,
    categoryId: null,
    category: null,
    budgetId: null,
    usageCount: 0,
    usageSince: null,
    lastUsedAt: null,
    sinkingGoalId: null,
    detectionMeta: null,
    createdById: 'user-1',
    createdAt: TIMESTAMP,
    updatedAt: TIMESTAMP,
    costPerUse: null,
    monthlySetAside: null,
    ...overrides,
  };
}

/** A `GET /payables` row as the API sends it (money as decimal strings). */
export function payableRow(overrides: Partial<Payable> & Pick<Payable, 'id' | 'vendor'>): Payable {
  return {
    workspaceId: 'workspace-1',
    direction: 'payable',
    amount: '100.00',
    currency: 'USD',
    dueDate: null,
    status: 'to_pay',
    paidAmount: '0.00',
    linkedTransactionId: null,
    source: 'manual',
    isRecurring: false,
    recurrence: null,
    seriesId: null,
    occurrenceDate: null,
    baseAmount: null,
    skippedAt: null,
    remindDaysBefore: 3,
    comment: null,
    loanWalletId: null,
    lateReason: null,
    lateReasonNote: null,
    statementId: null,
    paidAt: null,
    dueSoonNotifiedAt: null,
    createdById: 'user-1',
    createdAt: TIMESTAMP,
    updatedAt: TIMESTAMP,
    deletedAt: null,
    ...overrides,
  };
}

export function workspaceMember(
  overrides: Partial<WorkspaceMember> & Pick<WorkspaceMember, 'id'>,
): WorkspaceMember {
  return {
    memberId: `member-${overrides.id}`,
    role: 'member',
    permissions: null,
    joinedAt: TIMESTAMP,
    ...overrides,
  };
}

/** `GET /workspaces/:id`: the workspace with its members. */
export function workspaceDetail(overrides: Partial<WorkspaceDetail> = {}): WorkspaceDetail {
  return {
    id: 'workspace-1',
    name: 'Home',
    description: null,
    icon: null,
    color: null,
    backgroundImage: null,
    currency: 'USD',
    isFavorite: false,
    settings: null,
    ownerId: 'user-1',
    createdAt: TIMESTAMP,
    updatedAt: TIMESTAMP,
    members: [],
    ...overrides,
  };
}

export function receiptRecord(
  overrides: Partial<ReceiptRecord> & Pick<ReceiptRecord, 'id'>,
): ReceiptRecord {
  return {
    statementId: null,
    transactionId: null,
    source: 'scan',
    subject: 'Receipt',
    sender: 'scan',
    receivedAt: TIMESTAMP,
    status: 'draft',
    stage: 'submit',
    language: null,
    metadata: null,
    parsedData: null,
    confidence: null,
    taxAmount: null,
    isDuplicate: false,
    duplicateOfId: null,
    locationLat: null,
    locationLng: null,
    locationSource: null,
    locationAccuracyM: null,
    locationUpdatedAt: null,
    category: null,
    createdAt: TIMESTAMP,
    ...overrides,
  };
}

/** `POST /workspaces`, and a row of `GET /workspaces`. */
export function workspaceSummary(overrides: Partial<WorkspaceSummary> = {}): WorkspaceSummary {
  const { members: _members, ...summary } = workspaceDetail();
  return { ...summary, ...overrides };
}

/** `GET /auth/me`, and the `user` of the profile updates. */
export function currentUser(overrides: Partial<CurrentUser> = {}): CurrentUser {
  return {
    id: 'user-1',
    email: 'user@example.com',
    name: 'User',
    role: 'user',
    workspaceId: 'workspace-1',
    permissions: null,
    telegramId: null,
    telegramChatId: null,
    locale: 'en',
    timeZone: null,
    dateFormat: 'auto',
    firstDayOfWeek: null,
    uiDensity: 'comfortable',
    reduceMotion: false,
    showDailyQuote: true,
    roundAmounts: true,
    themePreference: 'system',
    mapStylePreference: null,
    lastLogin: null,
    avatarUrl: null,
    onboardingCompletedAt: null,
    welcomeTutorialSeenAt: null,
    pageHintsSeen: {},
    passwordSet: true,
    changelogSeenId: null,
    changelogSeenAt: null,
    ...overrides,
  };
}

/** The `user` of `POST /auth/login` and `POST /auth/register`. */
export function authUser(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    id: 'user-1',
    email: 'user@example.com',
    name: 'User',
    role: 'user',
    workspaceId: null,
    lastWorkspaceId: null,
    locale: 'en',
    timeZone: null,
    themePreference: 'system',
    mapStylePreference: null,
    avatarUrl: null,
    onboardingCompletedAt: null,
    ...overrides,
  };
}

/** `GET /insights`: one page of insights. */
export function insightPage(items: Insight[]) {
  return { items, total: items.length, limit: 50, offset: 0 };
}

/** A jurisdiction as `GET /tax/settings` and `GET /tax/jurisdictions` send it: Germany by default. */
export function taxJurisdictionItem(
  overrides: Partial<TaxJurisdictionItem> = {},
): TaxJurisdictionItem {
  return {
    id: 'jurisdiction-de',
    code: 'DE',
    name: 'Germany',
    taxName: 'USt',
    currency: 'EUR',
    scheme: 'vat',
    isEu: true,
    filingPeriod: 'quarterly',
    registrationThreshold: '25000.00',
    thresholdPeriod: 'calendar_year',
    ...overrides,
  };
}

/** A row of `GET /transactions`: an unverified expense of 10.00 USD. */
export function transactionItem(
  overrides: Partial<TransactionListItem> & Pick<TransactionListItem, 'id'>,
): TransactionListItem {
  return {
    statementId: null,
    cryptoWalletId: null,
    transactionDate: '2026-01-01',
    transactionType: 'expense',
    isVerified: false,
    documentNumber: null,
    counterpartyName: 'Merchant',
    counterpartyBin: null,
    counterpartyAccount: null,
    counterpartyBank: null,
    paymentPurpose: 'Purchase',
    debit: '10.00',
    credit: null,
    currency: 'USD',
    exchangeRate: null,
    amountForeign: null,
    amountForeignCurrency: null,
    categoryId: null,
    branchId: null,
    walletId: null,
    article: null,
    comments: null,
    category: null,
    branch: null,
    wallet: null,
    amount: '-10.00',
    ownerMemberId: null,
    isPrivate: false,
    excludedFromBudgets: false,
    movedToOwnAccount: false,
    ownAccountName: null,
    countsAsFlow: false,
    isPending: false,
    privateCategoryId: null,
    transferPairId: null,
    transferPairSource: null,
    transferPairKind: null,
    reimbursementOfId: null,
    createdAt: TIMESTAMP,
    updatedAt: TIMESTAMP,
    ...overrides,
  };
}

/** `GET /storage/files/:id` for a statement with no rows, links or shares. */
export function storageFileDetails(id: string, tags: StorageTag[] = []): StorageFileDetails {
  return {
    statement: {
      id,
      fileName: 'statement-2026-03.pdf',
      fileType: 'pdf',
      fileSize: 1024,
      bankName: 'Example Bank',
      accountNumber: null,
      statementDateFrom: null,
      statementDateTo: null,
      status: 'parsed',
      totalDebit: '0.00',
      totalCredit: '0.00',
      currency: 'EUR',
      createdAt: TIMESTAMP,
      deletedAt: null,
      categoryId: null,
      category: null,
      folderId: null,
      folder: null,
      tags,
    },
    transactions: [],
    sharedLinks: [],
    permissions: [],
    tags,
    isOwner: true,
    canShare: true,
    canDownload: true,
    fileAvailability: { onDisk: true, inDb: false, status: 'disk' },
  };
}

export function healthCheck(
  overrides: Partial<SystemHealthCheck> & Pick<SystemHealthCheck, 'key'>,
): SystemHealthCheck {
  return { level: 'ok', reason: 'ok', since: null, freeBytes: null, url: null, ...overrides };
}

export function healthQueue(
  overrides: Partial<SystemHealthQueue> & Pick<SystemHealthQueue, 'name'>,
): SystemHealthQueue {
  return {
    level: 'ok',
    reason: 'ok',
    workerSeenAt: TIMESTAMP,
    waiting: 0,
    delayed: 0,
    active: 0,
    failed: 0,
    oldestWaitingSeconds: null,
    ...overrides,
  };
}

/** A healthy server; override the part a test is about. */
export function systemHealth(overrides: Partial<AdminSystemHealth> = {}): AdminSystemHealth {
  return {
    level: 'ok',
    checkedAt: TIMESTAMP,
    services: [healthCheck({ key: 'database' }), healthCheck({ key: 'redis' })],
    queues: [healthQueue({ name: 'ledger-sync' }), healthQueue({ name: 'statement-parsing' })],
    config: [
      healthCheck({ key: 'smtp', level: 'off', reason: 'not_configured' }),
      healthCheck({ key: 'push' }),
      healthCheck({ key: 'backups', level: 'off', reason: 'not_configured' }),
      healthCheck({ key: 'app_url', url: 'https://budget.example.co.il' }),
      healthCheck({ key: 'encryption_key' }),
    ],
    ...overrides,
  };
}
