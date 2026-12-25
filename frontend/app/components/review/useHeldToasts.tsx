'use client';

import Link from '@mui/material/Link';
import NextLink from 'next/link';
import type { ReactElement } from 'react';
import toast from 'react-hot-toast';
import { useIntlayer, useLocale } from '@/app/i18n';
import { plural } from '@/app/lib/plural';

type Text = { value: string };
type HeldStatement = { id: string; name: string };

/** What confirming rows answers: how many were confirmed, and those a held statement kept. */
export type ApprovalResult = {
  approved: number;
  held: number;
  heldStatements?: readonly HeldStatement[];
};

/** Long enough to read the reason and follow a link. */
const HELD_MS = 10_000;

/** "1 row not confirmed: this statement is waiting for your check…", in the reader's plural form. */
export function heldRows(locale: string, count: number, texts: Record<string, Text>): string {
  return plural(locale, count, {
    one: texts.confirmAllHeldOne.value,
    few: texts.confirmAllHeldFew.value,
    many: texts.confirmAllHeldMany.value,
  });
}

const statementLink = (statement: HeldStatement, label: string): ReactElement => (
  <Link key={statement.id} component={NextLink} href={`/statements/${statement.id}/edit`}>
    {label}
  </Link>
);

/**
 * Why rows were not confirmed: one statement is named with a link to its page; several
 * are counted and each linked by its file name, so the reader knows where to press
 * "Confirm discrepancy".
 */
export function heldMessage(
  locale: string,
  { held, heldStatements = [] }: ApprovalResult,
  texts: Record<string, Text>,
): ReactElement {
  if (heldStatements.length < 2) {
    const [statement] = heldStatements;
    const open = statement && texts.openHeldStatement.value.replace('{{name}}', statement.name);
    return (
      <span>
        {heldRows(locale, held, texts)} {statement ? statementLink(statement, open) : null}
      </span>
    );
  }
  const text = plural(locale, held, {
    one: texts.heldStatementsOne.value,
    few: texts.heldStatementsFew.value,
    many: texts.heldStatementsMany.value,
  }).replace('{{statements}}', String(heldStatements.length));
  return (
    <span>
      {text}{' '}
      {heldStatements.flatMap((statement, index) => [
        index > 0 ? ', ' : null,
        statementLink(statement, statement.name),
      ])}
    </span>
  );
}

/**
 * The toasts after confirming rows (Review, a transaction's drawer) and after a receipt is
 * attached. Rows of a statement held for a check are not confirmed (#1770): they are named,
 * and "Confirmed 0" is not shown beside them; a receipt's bank row left waiting is said too.
 */
export function useHeldToasts(): {
  /** The success line (`{{count}}` becomes the number confirmed) and the rows left waiting. */
  approval: (result: ApprovalResult, success: string) => void;
  /** Says the attached bank row stays waiting; true when it did. */
  receipt: (approval: { rowHeld: boolean }) => boolean;
} {
  const { locale } = useLocale();
  const texts = useIntlayer('statementEditPage').labels;
  return {
    approval: (result, success) => {
      if (result.approved > 0 || result.held === 0) {
        toast.success(success.replace('{{count}}', String(result.approved)));
      }
      if (result.held > 0) {
        toast.error(heldMessage(locale, result, texts), { duration: HELD_MS });
      }
    },
    receipt: ({ rowHeld }) => {
      if (rowHeld) toast.success(texts.receiptRowHeld.value, { duration: HELD_MS });
      return rowHeld;
    },
  };
}
