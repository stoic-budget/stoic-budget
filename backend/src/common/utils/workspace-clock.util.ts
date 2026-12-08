import type { Day } from '../../contracts/money/day';
import { Workspace } from '../../entities/workspace.entity';
import { localMidnight } from '../../modules/pay-period/pay-period-dates';
import { todayInZone, type WorkspaceZoneSource, zoneOrUtc } from './workspace-time-zone.util';

/** Any repository: its entity manager reaches the workspace repository, so no new provider is needed. */
type RepositoryLike = { manager?: { getRepository?: (entity: typeof Workspace) => unknown } };

function workspacesOf(repository: RepositoryLike | null | undefined): WorkspaceZoneSource | null {
  try {
    return (
      (repository?.manager?.getRepository?.(Workspace) as WorkspaceZoneSource | undefined) ?? null
    );
  } catch {
    // A manager that cannot hand out the workspace repository leaves the zone unreadable: UTC.
    return null;
  }
}

/**
 * The zone a workspace keeps its days in, read through any repository the service already has
 * (cached for a minute, see `loadWorkspaceTimeZone`); UTC only when it cannot be read.
 */
export const clockZone = (
  repository: RepositoryLike | null | undefined,
  workspaceId: string,
): Promise<string> => zoneOrUtc(workspacesOf(repository), workspaceId);

/** Today on the workspace's calendar, not the server's. */
export async function clockToday(
  repository: RepositoryLike | null | undefined,
  workspaceId: string,
  now: Date = new Date(),
): Promise<Day> {
  return todayInZone(await clockZone(repository, workspaceId), now);
}

/**
 * Today on the workspace's calendar as a `Date` at local midnight, for the period helpers that
 * read `getFullYear()/getMonth()/getDate()`: 23:30 UTC on 29 March is the 30th for Berlin, and a
 * plain `new Date()` would still say the 29th. Not an instant: never compare it with timestamps.
 */
export async function clockDate(
  repository: RepositoryLike | null | undefined,
  workspaceId: string,
  now: Date = new Date(),
): Promise<Date> {
  return localMidnight(await clockToday(repository, workspaceId, now));
}

/**
 * The rows whose own workspace has reached `keep`'s condition today. A sweep over every workspace
 * fetches with the widest bound (UTC's tomorrow covers the furthest-ahead zone) and filters here,
 * so a workspace is never acted on a day early or late by the server's clock.
 */
export async function keepByOwnDay<T extends { workspaceId: string }>(
  repository: RepositoryLike | null | undefined,
  rows: T[],
  keep: (row: T, today: Day) => boolean,
): Promise<T[]> {
  const days = new Map<string, Promise<Day>>();
  const kept: T[] = [];
  for (const row of rows) {
    if (!days.has(row.workspaceId))
      days.set(row.workspaceId, clockToday(repository, row.workspaceId));
    if (keep(row, (await days.get(row.workspaceId)) as Day)) kept.push(row);
  }
  return kept;
}
