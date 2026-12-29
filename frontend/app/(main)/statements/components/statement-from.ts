import { PLACEHOLDER_SENDERS } from '@/app/lib/receipt-merchant';
import type { StatementColumn } from './columns/statement-columns';

interface FromInput {
  sender?: string | null;
  user?: { name?: string | null; email?: string | null } | null;
}

/** How a file handed in came, in words; an upload from the desktop is stored as "camera-scan" too. */
export interface FromChannelLabels {
  upload: string;
  telegram: string;
}

type FromValue = { channel: keyof FromChannelLabels } | { text: string };

const fromOf = (statement: FromInput): FromValue => {
  const member = (statement.user?.name || statement.user?.email || '').trim();
  if (member) return { text: member };
  const sender = (statement.sender || '').trim();
  if (PLACEHOLDER_SENDERS.has(sender)) {
    return { channel: sender === 'telegram' ? 'telegram' : 'upload' };
  }
  return { text: sender };
};

/** What the From column shows: the member, the e-mail sender, or how the file came, never a stored key. */
export const statementFromLabel = (statement: FromInput, labels: FromChannelLabels): string => {
  const from = fromOf(statement);
  return 'channel' in from ? labels[from.channel] : from.text;
};

const fromKey = (statement: FromInput): string => {
  const from = fromOf(statement);
  return 'channel' in from ? `channel:${from.channel}` : `text:${from.text}`;
};

/**
 * From says nothing when every row on the page has the same value there (all
 * uploads, say), so the column steps aside until the rows differ.
 */
export const withoutUniformFrom = (
  columns: StatementColumn[] | undefined,
  statements: FromInput[],
): StatementColumn[] | undefined => {
  if (!columns?.some(column => column.id === 'from' && column.visible)) {
    return columns;
  }
  if (new Set(statements.map(fromKey)).size > 1) {
    return columns;
  }
  return columns.map(column => (column.id === 'from' ? { ...column, visible: false } : column));
};
