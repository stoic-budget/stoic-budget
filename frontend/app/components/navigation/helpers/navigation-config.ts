import React, { type ReactNode } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  BarChart2,
  BookmarkOutline,
  Building2,
  Calculator,
  Compass,
  CreditCard,
  FileText,
  Flag,
  Inbox,
  Landmark,
  LayoutDashboard,
  Lightbulb,
  PiggyBank,
  ReceiptText,
  Scale,
  Store,
  Table,
  Tag,
  Trash2,
  TrendingUp,
  Wallet,
  Workflow,
} from '@/app/components/icons';
import { WalletCards } from '@/app/components/icons/wallet-cards';
import { extensionNavItems } from '@/app/extensions/nav-items';
import { DEFAULT_APP_ROUTE } from '@/app/lib/default-app-route';
import type { NavGroupId } from './nav-groups';

export type { AppLocale as AppLanguage } from '@/app/lib/locale';
export { groupNavItems, type NavEntry } from './group-nav-items';
export { activeNavPath, isNavItemActive } from './nav-active';
export { buildNavGroups, type NavGroup, type NavGroupId } from './nav-groups';
export { buildUserMenuNavItems } from './user-menu-nav-items';

export interface NavItem {
  label: ReactNode;
  path: string;
  icon: React.ReactElement;
  permission: string;
  /** Only offered while experimental mode is on — the feature is unfinished. */
  experimental?: boolean;
  /** Hidden in the home profile: household money has no invoices or ledger. */
  businessOnly?: boolean;
  /** The sidebar folds the item under this group; without one it stays a row of its own. */
  group?: NavGroupId;
}

export const TRASH_PATH = '/statements/trash';

export type WorkspaceProfile = 'home' | 'business';

/** Business is how every workspace behaved before the profile existed. */
export function workspaceProfileOf(
  workspace?: { settings?: Record<string, unknown> | null } | null,
): WorkspaceProfile {
  return workspace?.settings?.profile === 'home' ? 'home' : 'business';
}

/** The one filter the sidebar, the mobile menu and the tutorial share. */
export function isNavItemVisible(
  item: NavItem,
  context: {
    hasPermission: (permission: string) => boolean;
    experimentalMode: boolean;
    profile: WorkspaceProfile;
  },
): boolean {
  if (!context.hasPermission(item.permission)) return false;
  if (item.experimental && !context.experimentalMode) return false;
  if (item.businessOnly && context.profile === 'home') return false;
  return true;
}

export function buildNavItems(nav: {
  dashboard: unknown;
  allTransactions: unknown;
  statements: unknown;
  expenses: unknown;
  income: unknown;
  tables: unknown;
  workspaces: unknown;
  reports: unknown;
  netWorth: unknown;
  holdings: unknown;
  forecast: unknown;
  advice: unknown;
  budgets: unknown;
  goals: unknown;
  roi: unknown;
  subscriptions: unknown;
  crypto: unknown;
  ledger: unknown;
  invoices: unknown;
  review: unknown;
  accounts: unknown;
  payees: unknown;
  trash: unknown;
  categories: unknown;
  tags: unknown;
  rules: unknown;
}): NavItem[] {
  return [
    {
      label: nav.dashboard as ReactNode,
      path: DEFAULT_APP_ROUTE,
      icon: React.createElement(LayoutDashboard, { size: 18 }),
      permission: 'statement.view',
    },
    {
      label: nav.statements as ReactNode,
      path: '/statements',
      group: 'transactions',
      icon: React.createElement(FileText, { size: 18 }),
      permission: 'statement.view',
    },
    {
      label: nav.expenses as ReactNode,
      path: '/statements/pay',
      group: 'transactions',
      icon: React.createElement(ArrowUpRight, { size: 18 }),
      permission: 'payable.view',
    },
    {
      label: nav.income as ReactNode,
      path: '/statements/receive',
      group: 'transactions',
      icon: React.createElement(ArrowDownLeft, { size: 18 }),
      permission: 'payable.view',
    },
    {
      label: nav.allTransactions as ReactNode,
      path: '/statements/transactions',
      group: 'transactions',
      icon: React.createElement(Banknote, { size: 18 }),
      permission: 'transaction.view',
    },
    {
      label: nav.payees as ReactNode,
      path: '/statements/payees',
      group: 'transactions',
      icon: React.createElement(Store, { size: 18 }),
      permission: 'transaction.view',
    },
    {
      label: nav.trash as ReactNode,
      path: TRASH_PATH,
      group: 'transactions',
      icon: React.createElement(Trash2, { size: 18 }),
      // Deleted statements and receipts, listed under the same guard as the living ones.
      permission: 'statement.view',
    },
    {
      label: nav.review as ReactNode,
      path: '/review',
      icon: React.createElement(Inbox, { size: 18 }),
      permission: 'transaction.view',
    },
    {
      label: nav.accounts as ReactNode,
      path: '/accounts',
      icon: React.createElement(WalletCards, { size: 18 }),
      permission: 'wallet.view',
    },
    {
      label: nav.categories as ReactNode,
      path: '/categories',
      group: 'classification',
      icon: React.createElement(BookmarkOutline, { size: 18 }),
      permission: 'category.view',
    },
    {
      label: nav.tags as ReactNode,
      path: '/tags',
      group: 'classification',
      icon: React.createElement(Tag, { size: 18 }),
      permission: 'tag.view',
    },
    {
      label: nav.rules as ReactNode,
      path: '/rules',
      group: 'classification',
      icon: React.createElement(Workflow, { size: 18 }),
      permission: 'category.view',
    },
    {
      label: nav.budgets as ReactNode,
      path: '/budgets',
      icon: React.createElement(PiggyBank, { size: 18 }),
      permission: 'budget.view',
    },
    {
      label: nav.goals as ReactNode,
      path: '/goals',
      icon: React.createElement(Flag, { size: 18 }),
      permission: 'goal.view',
    },
    {
      label: nav.subscriptions as ReactNode,
      path: '/subscriptions',
      icon: React.createElement(CreditCard, { size: 18 }),
      permission: 'subscription.view',
    },
    {
      label: nav.reports as ReactNode,
      path: '/reports',
      group: 'analytics',
      icon: React.createElement(BarChart2, { size: 18 }),
      permission: 'statement.view',
    },
    {
      label: nav.netWorth as ReactNode,
      path: '/net-worth',
      group: 'analytics',
      icon: React.createElement(TrendingUp, { size: 18 }),
      // Matches the endpoint's own guard (Permission.REPORT_VIEW) so the item
      // is not offered to roles that would only get a 403 from it.
      permission: 'report.view',
    },
    {
      label: nav.forecast as ReactNode,
      path: '/forecast',
      group: 'analytics',
      icon: React.createElement(Compass, { size: 18 }),
      // Reads the same aggregates as the dashboard and net worth (Permission.REPORT_VIEW).
      permission: 'report.view',
    },
    {
      label: nav.advice as ReactNode,
      path: '/advice',
      group: 'analytics',
      icon: React.createElement(Lightbulb, { size: 18 }),
      permission: 'statement.view',
    },
    {
      label: nav.holdings as ReactNode,
      path: '/holdings',
      group: 'investments',
      icon: React.createElement(Landmark, { size: 18 }),
      // Investments, metals and property read through the same guard as net worth.
      permission: 'report.view',
    },
    {
      label: nav.crypto as ReactNode,
      path: '/crypto',
      group: 'investments',
      // Crypto wallets are wallets: the endpoints guard on the same permission,
      // so the item is offered to exactly the roles that can open it.
      icon: React.createElement(Wallet, { size: 18 }),
      permission: 'wallet.view',
    },
    {
      label: nav.roi as ReactNode,
      path: '/roi',
      group: 'investments',
      icon: React.createElement(Calculator, { size: 18 }),
      // A standalone calculator that reads nothing of the workspace's data,
      // so being a member is enough to open it.
      permission: 'statement.view',
    },
    {
      label: nav.invoices as ReactNode,
      path: '/invoices',
      group: 'business',
      icon: React.createElement(ReceiptText, { size: 18 }),
      permission: 'invoice.view',
      businessOnly: true,
    },
    {
      label: nav.ledger as ReactNode,
      path: '/ledger',
      group: 'business',
      icon: React.createElement(Scale, { size: 18 }),
      permission: 'ledger.view',
      // Behind experimental mode until the ledger has been used on real books for a while.
      experimental: true,
      businessOnly: true,
    },
    {
      label: nav.tables as ReactNode,
      path: '/custom-tables',
      group: 'business',
      icon: React.createElement(Table, { size: 18 }),
      permission: 'statement.view',
      businessOnly: true,
    },
    {
      label: nav.workspaces as ReactNode,
      path: '/workspaces',
      icon: React.createElement(Building2, { size: 18 }),
      permission: 'workspaces.view',
    },
    ...extensionNavItems(nav),
  ];
}
