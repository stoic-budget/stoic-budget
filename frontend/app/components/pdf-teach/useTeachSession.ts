'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import apiClient from '@/app/lib/api';
import { invalidateFinancialData } from '@/app/lib/invalidate-document-lists';
import { checkContract } from '@/app/lib/query-fn-schema';
import {
  hasTextUnderText,
  isAreaBigEnough,
  missingGroups,
  nextTag,
  type TeachPreview,
  type TeachRegion,
  type TeachTag,
  withRegion,
} from './teach-utils';

/** Marks settle for this long before the file is read with them. */
const PREVIEW_DELAY_MS = 450;

export interface TeachSession {
  /** The statement being marked; null while the marking mode is off. */
  statementId: string | null;
  words: ReturnType<typeof useLayoutWords>['data'];
  /** The file holds old text under the visible one, and the parser reads both. */
  textUnderText: boolean;
  regions: TeachRegion[];
  activeTag: TeachTag;
  /** Takes a tag in hand and arms drawing with it; the armed tag again disarms. */
  setActiveTag: (tag: TeachTag) => void;
  /**
   * Whether a finger or a pen draws: it scrolls the page until a tag is
   * tapped, and one area drawn it scrolls again. A mouse always draws.
   */
  armed: boolean;
  addRegion: (region: Omit<TeachRegion, 'tag'>) => void;
  removeRegion: (index: number) => void;
  missing: TeachTag[][];
  preview: TeachPreview | null;
  reading: boolean;
  saving: boolean;
  save: () => Promise<boolean>;
  /** Each page's width in points, as the PDF gives it, to scale the marks to the page drawn. */
  pageWidths: Record<number, number>;
  setPageWidth: (page: number, width: number) => void;
}

function useLayoutWords(statementId: string | null) {
  const url = `/statements/${statementId}/layout-words`;
  return useQuery({
    queryKey: ['statements', statementId, 'layout-words'],
    enabled: statementId !== null,
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async () => {
      const response = await apiClient.get(url);
      return (await checkContract('StatementLayoutWords', response.data, url)).words;
    },
  });
}

/**
 * The marks on one statement: the areas drawn, the tag in hand, how the file
 * reads with them (asked again whenever they change) and saving them, which
 * teaches the workspace the layout and reads the statement again.
 */
export function useTeachSession(statementId: string | null): TeachSession {
  const words = useLayoutWords(statementId);
  const [regions, setRegions] = useState<TeachRegion[]>([]);
  const [activeTag, setActiveTag] = useState<TeachTag>('date');
  const [armed, setArmed] = useState(false);
  const [preview, setPreview] = useState<TeachPreview | null>(null);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pageWidths, setPageWidths] = useState<Record<number, number>>({});
  // The marks belong to one statement. The preview stays mounted when closed, so another
  // statement starts clean; reset while rendering, before anything is asked with old marks.
  const [markedId, setMarkedId] = useState(statementId);
  if (statementId !== null && statementId !== markedId) {
    setMarkedId(statementId);
    setRegions([]);
    setActiveTag('date');
    setArmed(false);
    setPreview(null);
    setReading(false);
    setSaving(false);
    setPageWidths({});
  }
  const missing = missingGroups(regions);

  useEffect(() => {
    if (statementId === null || missingGroups(regions).length > 0) {
      setPreview(null);
      // A request cancelled by this change never reports back.
      setReading(false);
      return;
    }
    let cancelled = false;
    const url = `/statements/${statementId}/teach/preview`;
    const timer = setTimeout(async () => {
      setReading(true);
      try {
        const response = await apiClient.post(url, { regions });
        const answer = await checkContract('TeachLayoutPreview', response.data, url);
        if (!cancelled) {
          setPreview(answer);
        }
      } catch (error) {
        console.error('Teach preview failed', error);
      } finally {
        if (!cancelled) {
          setReading(false);
        }
      }
    }, PREVIEW_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [statementId, regions]);

  const addRegion = (area: Omit<TeachRegion, 'tag'>) => {
    if (!isAreaBigEnough(area)) {
      return;
    }
    const next = withRegion(regions, { ...area, tag: activeTag });
    setRegions(next);
    setActiveTag(nextTag(next, activeTag));
    setArmed(false);
  };

  const removeRegion = (index: number) => {
    setRegions(regions.filter((_, at) => at !== index));
  };

  const save = async (): Promise<boolean> => {
    if (statementId === null) {
      return false;
    }
    setSaving(true);
    const url = `/statements/${statementId}/teach`;
    try {
      const response = await apiClient.post(url, { regions });
      await checkContract('StatementWritten', response.data, url);
      // The statement is read again: its rows and status change everywhere.
      invalidateFinancialData();
      return true;
    } catch (error) {
      console.error('Teaching the layout failed', error);
      return false;
    } finally {
      setSaving(false);
    }
  };

  return {
    statementId,
    words: words.data,
    textUnderText: hasTextUnderText(words.data ?? []),
    regions,
    activeTag,
    setActiveTag: tag => {
      setActiveTag(tag);
      // The tag in hand taken again lets the finger scroll instead.
      setArmed(!(armed && tag === activeTag));
    },
    armed,
    addRegion,
    removeRegion,
    missing,
    preview,
    reading,
    saving,
    save,
    pageWidths,
    setPageWidth: (page, width) =>
      setPageWidths(current => (current[page] === width ? current : { ...current, [page]: width })),
  };
}

/**
 * Marking mode for the preview: on when it was opened for it, or switched on
 * from its menu to teach the statement again; the session runs only then.
 */
export function useTeachMode(isOpen: boolean, teach: boolean, statementId: string) {
  const [teaching, setTeaching] = useState(teach);
  useEffect(() => setTeaching(teach), [teach, isOpen]);
  const session = useTeachSession(isOpen && teaching ? statementId : null);
  return { teaching, session, teachAgain: () => setTeaching(true) };
}
