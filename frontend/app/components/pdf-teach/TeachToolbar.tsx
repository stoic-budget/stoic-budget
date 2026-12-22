'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { useIntlayer, useLocale } from '@/app/i18n';
import { shareOfferDismissed, TeachShareDialog } from './TeachShareDialog';
import {
  regionWarnings,
  TAG_TONE,
  TEACH_TAGS,
  type TeachPreview,
  type TeachTag,
} from './teach-utils';
import type { TeachSession } from './useTeachSession';

/** Checks a changed layout breaks; a failed one keeps the statement for review. */
const FORMAT_CHECKS = [
  'balance_chain',
  'balance_mismatch',
  'printed_balances',
  'printed_totals',
  'section_totals',
];

/** Keys that take a tag (1–9) or drop the last area, unless the user is typing. */
function useTeachKeys(session: TeachSession) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest('input, textarea, [contenteditable="true"]')
      ) {
        return;
      }
      const tag = TEACH_TAGS[Number(event.key) - 1];
      if (/^[1-9]$/.test(event.key) && tag) {
        session.setActiveTag(tag);
      } else if (event.key === 'Backspace' || event.key === 'Delete') {
        session.removeRegion(session.regions.length - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [session]);
}

function chainLine(
  preview: TeachPreview,
  text: { chainUnknown: string; chainOk: string; chainBroken: string },
) {
  const chain = preview.checks.find(check => check.code === 'balance_chain');
  if (!chain) {
    return text.chainUnknown;
  }
  return chain.passed ? text.chainOk : text.chainBroken.replace('{row}', String(chain.row ?? '?'));
}

/**
 * The marking toolbar under the pages: the tags (the one in hand drawn next),
 * what is still missing or how the file reads with the marks, and saving.
 */
export function TeachToolbar({ session, onDone }: { session: TeachSession; onDone: () => void }) {
  const [sharing, setSharing] = useState(false);
  const t = useIntlayer('pdfTeach');
  const router = useRouter();
  const { locale } = useLocale();
  useTeachKeys(session);
  const label = (tag: TeachTag) => t.tags[tag].value;
  /** A dash for rows in more than one currency: they have no total. */
  const money = (value: number | null) =>
    value === null
      ? '—'
      : value.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const { preview } = session;
  const failed = preview?.checks.some(check => !check.passed && FORMAT_CHECKS.includes(check.code));
  // Nothing reads with complete marks: say what to change, and offer the rows by hand instead
  // where the statement's page takes them.
  const noRows =
    Boolean(session.words) &&
    session.missing.length === 0 &&
    preview?.transactions === 0 &&
    !session.reading;
  const tagList = new Intl.ListFormat(locale, { type: 'conjunction' });
  // Areas that do not look like what their tag stands for, said as the parser will judge them,
  // one line per kind.
  const warnings = regionWarnings(session.regions, session.words ?? [], session.textUnderText).map(
    ({ kind, tags }) =>
      tags.length === 1
        ? t.warnings[kind].value.replace('{tag}', label(tags[0]))
        : t.warnings[`${kind}Many`].value.replace('{tags}', tagList.format(tags.map(label))),
  );
  if (session.textUnderText) {
    warnings.unshift(t.warnings.textUnderText.value);
  }

  const status = (() => {
    if (!session.words) {
      return t.status.loadingWords.value;
    }
    if (session.missing.length > 0) {
      const groups = session.missing.map(group => group.map(label).join(' / '));
      return t.status.markNext.value.replace('{tags}', groups.join(', '));
    }
    if (session.reading || !preview) {
      return t.status.reading.value;
    }
    if (noRows) {
      return t.status.noRows.value;
    }
    return [
      t.status.found.value.replace('{count}', String(preview.transactions)),
      chainLine(preview, {
        chainUnknown: t.status.chainUnknown.value.replace('{tag}', label('balance')),
        chainOk: t.status.chainOk.value,
        chainBroken: t.status.chainBroken.value,
      }),
      t.status.totals.value
        .replace('{debit}', money(preview.totalDebit))
        .replace('{credit}', money(preview.totalCredit)),
    ].join(' · ');
  })();

  const save = async () => {
    if (await session.save()) {
      toast.success(`${t.saved.value}. ${t.teachAgainWhere.value}`, { duration: 7000 });
      // Then the offer to share the layout with the project, unless declined for good.
      if (shareOfferDismissed()) {
        onDone();
      } else {
        setSharing(true);
      }
    } else {
      toast.error(t.saveFailed.value);
    }
  };

  // No marking makes it add up: keep what reads, then correct the rows on the statement page.
  const fixByHand = async () => {
    if (await session.save()) {
      onDone();
      router.push(`/statements/${session.statementId}/edit`);
    } else {
      toast.error(t.saveFailed.value);
    }
  };

  // Nothing saved: the statement waits for review, and its page takes rows typed by hand.
  const enterByHand = () => {
    onDone();
    router.push(`/statements/${session.statementId}/edit`);
  };

  if (sharing && session.statementId) {
    return <TeachShareDialog statementId={session.statementId} onClose={onDone} />;
  }

  return (
    <div className="seneca-pdf-teach__toolbar" data-testid="teach-toolbar">
      <div className="seneca-pdf-teach__tags" role="radiogroup" aria-label={t.tagsLabel.value}>
        {TEACH_TAGS.map((tag, index) => (
          <button
            key={tag}
            type="button"
            role="radio"
            aria-checked={session.activeTag === tag}
            className={`seneca-pdf-teach__tag${session.activeTag === tag ? ' seneca-pdf-teach__tag--active' : ''}`}
            style={{ '--teach-tone': TAG_TONE[tag] } as React.CSSProperties}
            onClick={() => session.setActiveTag(tag)}
          >
            <span className="seneca-pdf-teach__tag-dot" aria-hidden />
            {label(tag)}
            {index < 9 ? <kbd className="seneca-pdf-teach__tag-key">{index + 1}</kbd> : null}
          </button>
        ))}
      </div>
      <p className="seneca-pdf-teach__hint">
        {session.armed ? null : <span className="seneca-pdf-teach__hint-touch">{t.touchHint}</span>}
        <span className={session.armed ? undefined : 'seneca-pdf-teach__hint-pointer'}>
          {t.hints[session.activeTag]}
        </span>
      </p>
      <div className="seneca-pdf-teach__footer">
        <p className="seneca-pdf-teach__status" aria-live="polite">
          {status}
          {noRows && preview?.rowsByHand ? (
            <>
              {' '}
              <button type="button" className="seneca-pdf-teach__fix-link" onClick={enterByHand}>
                {t.enterRowsByHand}
              </button>
            </>
          ) : null}
          {failed && !noRows ? (
            <span className="seneca-pdf-teach__warning">
              {t.status.checksFailed}{' '}
              <button
                type="button"
                className="seneca-pdf-teach__fix-link"
                disabled={session.saving || session.reading}
                onClick={fixByHand}
              >
                {t.fixRowsByHand}
              </button>
            </span>
          ) : null}
          {warnings.map(warning => (
            <span key={warning} className="seneca-pdf-teach__warning">
              {warning}
            </span>
          ))}
        </p>
        <button
          type="button"
          className="seneca-pdf-preview-modal__btn-accent"
          disabled={!preview || preview.transactions === 0 || session.saving || session.reading}
          onClick={save}
        >
          {session.saving ? t.saving : t.save}
        </button>
      </div>
    </div>
  );
}
