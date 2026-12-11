'use client';

import type React from 'react';
import { buildNavItems } from '@/app/components/navigation/helpers/navigation-config';
import { useIntlayer } from '@/app/i18n';

/**
 * A page's heading: the name its sidebar row has, so the row and the page it opens
 * always match. Pages with filters pass `summary`, a muted line saying what the page
 * shows right now. Pages inside another one draw their own breadcrumbs.
 */
export function PageTitle({
  path,
  summary,
}: {
  /** The sidebar path whose label the heading takes. */
  path: string;
  summary?: string;
}): React.JSX.Element {
  const { nav } = useIntlayer('navigation');
  const item = buildNavItems((nav ?? {}) as Parameters<typeof buildNavItems>[0]).find(
    candidate => candidate.path === path,
  );

  return (
    <div className="seneca-page-title">
      <h1 className="seneca-page-title__heading">{item?.label}</h1>
      {summary ? (
        <>
          {' '}
          <span className="seneca-page-title__summary" aria-live="polite">
            {summary}
          </span>
        </>
      ) : null}
    </div>
  );
}

/** A summary from the parts in force: empty ones are left out, the rest joined by a dot. */
export function joinSummary(parts: Array<string | null | undefined | false>): string | undefined {
  const kept = parts.filter(
    (part): part is string => typeof part === 'string' && part.trim() !== '',
  );
  return kept.length > 0 ? kept.join(' · ') : undefined;
}
