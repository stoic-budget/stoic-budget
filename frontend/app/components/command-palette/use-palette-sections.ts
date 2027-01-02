'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, FileText, Tag, Wallet } from '@/app/components/icons';
import { usePermissions } from '@/app/hooks/usePermissions';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { useLocale } from '@/app/i18n';
import { useExperimentalMode } from '@/app/lib/experimental-mode';
import { apiQueryDecoded } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';
import { getCategoryDisplayName } from '@/app/lib/statement-categories';
import type { Command, CommandGroup } from './command-registry';
import type { PageCommands } from './page-commands-store';
import { withShownCategoryNames } from './palette-category-names';

export type SearchResultKind = 'transaction' | 'statement' | 'payable' | 'receivable' | 'category';

export interface SearchResult {
  kind: SearchResultKind;
  id: string;
  title: string;
  subtitle: string | null;
  href: string;
  /** What holding Space over the result previews. */
  document: SearchResultDocument | null;
  /** A found row's day, signed amount and account; null for every other kind. */
  transaction: SearchResultTransaction | null;
}

export interface SearchResultTransaction {
  /** `YYYY-MM-DD`, a calendar day. */
  date: string;
  amount: number;
  currency: string;
  account: string | null;
}

export interface SearchResultDocument {
  source: 'statement' | 'receipt';
  id: string;
  fileName: string;
}

export type PaletteRow =
  | { kind: 'command'; id: string; command: Command }
  | { kind: 'result'; id: string; result: SearchResult };

/** `picker` is the headless single section of a picker (see PickerBody). */
export type SectionGroup = CommandGroup | 'results' | 'recent' | 'picker';

export interface PaletteSection {
  group: SectionGroup;
  rows: PaletteRow[];
  /** Overrides the group's own heading; the page section names itself. */
  title?: string;
}

/** Matches the backend's MIN_QUERY_LENGTH — no point sending shorter needles. */
const MIN_QUERY_LENGTH = 2;
const DEBOUNCE_MS = 250;

const GROUP_ORDER: CommandGroup[] = ['page', 'actions', 'navigation', 'settings', 'help'];

export const KIND_ICONS: Record<SearchResultKind, React.ReactNode> = {
  transaction: React.createElement(ArrowLeftRight, { size: 18 }),
  statement: React.createElement(FileText, { size: 18 }),
  payable: React.createElement(Wallet, { size: 18 }),
  receivable: React.createElement(Wallet, { size: 18 }),
  category: React.createElement(Tag, { size: 18 }),
};

function matches(command: Command, needle: string): boolean {
  if (!needle) {
    return true;
  }
  const haystack = [command.label, ...(command.keywords ?? [])].join(' ').toLowerCase();
  return haystack.includes(needle);
}

export function usePaletteSections(
  input: string,
  commands: Command[],
  page: PageCommands | null = null,
): {
  sections: PaletteSection[];
  rows: PaletteRow[];
  isSearchError: boolean;
} {
  const workspaceId = useWorkspaceId();
  const { hasPermission } = usePermissions();
  const experimentalMode = useExperimentalMode();
  const [query, setQuery] = useState('');

  // Only the backend call waits: static commands filter on every keystroke, so
  // the palette feels instant even while the search request is still in flight.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(input.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [input]);

  const searching = query.length >= MIN_QUERY_LENGTH;

  const searchQuery = useQuery({
    queryKey: queryKeys.search({ workspaceId, q: query }),
    queryFn: ({ signal }) =>
      apiQueryDecoded({ url: '/search', params: { q: query }, signal, contract: 'SearchResponse' }),
    enabled: searching,
    placeholderData: keepPreviousData,
  });

  // The server searches stored names; the list lets a category be found by the name shown.
  const categoriesQuery = useQuery({
    queryKey: queryKeys.categories(workspaceId),
    queryFn: ({ signal }) =>
      apiQueryDecoded({ url: '/categories', signal, contract: 'CategoryList' }),
    enabled: searching,
    staleTime: 5 * 60_000,
  });
  const { locale } = useLocale();

  const recentQuery = useQuery({
    queryKey: queryKeys.searchRecent(workspaceId),
    queryFn: ({ signal }) =>
      apiQueryDecoded({ url: '/search/recent', signal, contract: 'SearchResponse' }),
    enabled: input.trim().length === 0,
  });

  const needle = input.trim().toLowerCase();

  const sections = useMemo(() => {
    const visible = [...(page?.commands ?? []), ...commands].filter(
      command =>
        (!command.permission || hasPermission(command.permission)) &&
        (!command.experimental || experimentalMode) &&
        matches(command, needle),
    );

    const grouped: PaletteSection[] = GROUP_ORDER.map(group => ({
      group,
      title: group === 'page' ? page?.title : undefined,
      rows: visible
        .filter(command => command.group === group)
        .map(command => ({ kind: 'command' as const, id: command.id, command })),
    }));

    // Results go last so a landing debounce never shifts the rows above the cursor.
    const results = searching
      ? withShownCategoryNames({
          results: searchQuery.data?.results ?? [],
          categories: categoriesQuery.data ?? [],
          needle: query.toLowerCase(),
          adding: searchQuery.isFetched && !searchQuery.isPlaceholderData,
          shownName: category => getCategoryDisplayName(category, locale),
        })
      : [];
    const recent = needle === '' ? (recentQuery.data?.results ?? []) : [];
    const tail = searching
      ? [{ group: 'results' as const, rows: toResultRows(results) }]
      : [{ group: 'recent' as const, rows: toResultRows(recent) }];

    return [...grouped, ...tail].filter(section => section.rows.length > 0);
  }, [
    commands,
    page,
    hasPermission,
    experimentalMode,
    needle,
    searching,
    searchQuery.data,
    searchQuery.isFetched,
    searchQuery.isPlaceholderData,
    categoriesQuery.data,
    query,
    locale,
    recentQuery.data,
  ]);

  const rows = useMemo(() => sections.flatMap(section => section.rows), [sections]);

  return { sections, rows, isSearchError: searchQuery.isError };
}

function toResultRows(results: SearchResult[]): PaletteRow[] {
  return results.map(result => ({
    kind: 'result' as const,
    id: `${result.kind}:${result.id}`,
    result,
  }));
}
