'use client';

import Link from '@mui/material/Link';
import NextLink from 'next/link';
import type { ReactElement } from 'react';
import toast from 'react-hot-toast';
import { useIntlayer, useLocale } from '@/app/i18n';
import { plural } from '@/app/lib/plural';

type Text = { value: string };
type HeldStatement = { id: string; name: string | null };

/** What confirming rows answers: how many were confirmed, and those a held statement kept. */
export type ApprovalResult = {
  approved: number;
  held: number;
  heldStatements?: readonly HeldStatement[];
  /** Held statements in the trash: no page to open until restored, so counted, not linked. */
  heldStatementsInTrash?: number;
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

const forms = (texts: Record<string, Text>, key: string) => ({
  one: texts[`${key}One`].value,
  few: texts[`${key}Few`].value,
  many: texts[`${key}Many`].value,
});

/**
 * Why rows were not confirmed, always naming where they are. A statement that may be
 * opened is linked: by its file, or under a neutral label when another member keeps the
 * file name private. One in the trash is counted, with what to do: restore it first.
 */
export function heldMessage(
  locale: string,
  { held, heldStatements = [], heldStatementsInTrash: trash = 0 }: ApprovalResult,
  texts: Record<string, Text>,
): ReactElement {
  const linked = heldStatements.length;
  const inTrash =
    trash > 0
      ? plural(locale, trash, forms(texts, linked ? 'heldTrashMore' : 'heldTrashOnly'))
      : '';
  if (linked === 0 && trash > 0) {
    return (
      <span>
        {plural(locale, held, forms(texts, 'heldRowsWaiting'))} {inTrash}
      </span>
    );
  }
  if (linked + trash < 2) {
    const [statement] = heldStatements;
    const open = (name: string | null) =>
      name === null
        ? texts.openHiddenStatement.value
        : texts.openHeldStatement.value.replace('{{name}}', name);
    return (
      <span>
        {heldRows(locale, held, texts)}{' '}
        {statement ? statementLink(statement, open(statement.name)) : null}
      </span>
    );
  }
  const text = plural(locale, held, forms(texts, 'heldStatements')).replace(
    '{{statements}}',
    String(linked + trash),
  );
  return (
    <span>
      {text}{' '}
      {heldStatements.flatMap((statement, index) => [
        index > 0 ? ', ' : null,
        statementLink(statement, statement.name ?? texts.heldStatementHidden.value),
      ])}
      {inTrash ? ` ${inTrash}` : null}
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
