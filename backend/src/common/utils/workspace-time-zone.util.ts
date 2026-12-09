import type { Day } from '../../contracts/money/day';
import { currencyCodeOrDefault } from './currency.util';

/**
 * Which calendar day it is, and which wall clock it shows, for a workspace.
 *
 * The server runs in UTC, so `toISOString().slice(0, 10)` of an instant is the
 * UTC day, which is wrong for a workspace whose members live ahead of or behind
 * it (23:30 UTC on 29 March is already the 30th in Berlin). A workspace keeps
 * its zone in `settings.timeZone`; without one the owner's profile zone is used,
 * and without that UTC.
 */

const TIME_ZONE_KEY = 'timeZone';

/** Whether the name is an IANA zone this runtime knows. */
export function isTimeZone(name: unknown): name is string {
  if (typeof name !== 'string' || name.trim() === '') {
    return false;
  }
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

/** A zone falls back to UTC only when nobody set one, or the name is not a real zone. */
export function resolveTimeZone(timeZone: string | null | undefined): string {
  return isTimeZone(timeZone) ? timeZone : 'UTC';
}

/** How far ahead of UTC `timeZone` is at that instant, in milliseconds. */
export function zoneOffset(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const value = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find(part => part.type === type)?.value ?? '0');
  const asUtc = Date.UTC(
    value('year'),
    value('month') - 1,
    value('day'),
    value('hour'),
    value('minute'),
    value('second'),
  );
  return asUtc - at.getTime();
}

/**
 * The instant at which a wall clock in `timeZone` reads the given date and hour.
 *
 * The offset depends on the instant we are looking for, so the first guess is
 * corrected once and then checked again — enough to land on the right side of a
 * daylight-saving change.
 */
export function zonedTime(
  year: number,
  month: number,
  day: number,
  hour: number,
  timeZone: string,
): Date {
  const wallClock = Date.UTC(year, month, day, hour);
  // Each pass measures the offset again at the instant found so far, but always
  // corrects the same wall-clock target — subtracting twice would walk away.
  let utc = wallClock - zoneOffset(new Date(wallClock), timeZone);
  utc = wallClock - zoneOffset(new Date(utc), timeZone);
  return new Date(utc);
}

/** The calendar parts a wall clock in `timeZone` shows at that instant. */
export function zonedParts(
  at: Date,
  timeZone: string,
): { year: number; month: number; day: number } {
  const local = new Date(at.getTime() + zoneOffset(at, timeZone));
  return { year: local.getUTCFullYear(), month: local.getUTCMonth(), day: local.getUTCDate() };
}

/** The calendar day an instant falls on in `timeZone`. */
export function dayInZone(instant: Date, timeZone: string): Day {
  const { year, month, day } = zonedParts(instant, resolveTimeZone(timeZone));
  return `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}-${String(
    day,
  ).padStart(2, '0')}` as Day;
}

export function todayInZone(timeZone: string, now: Date = new Date()): Day {
  return dayInZone(now, timeZone);
}

/** The zone a workspace keeps its days in: its own setting, else its owner's, else UTC. */
export function workspaceTimeZone(
  workspace?: { settings?: Record<string, unknown> | null } | null,
  ownerTimeZone?: string | null,
): string {
  const own = workspace?.settings?.[TIME_ZONE_KEY];
  if (isTimeZone(own)) {
    return own;
  }
  return resolveTimeZone(ownerTimeZone);
}

/** Sets the zone on the settings blob without touching other keys. */
export const mergeWorkspaceTimeZone = (
  current: Record<string, unknown> | null | undefined,
  timeZone: string,
): Record<string, unknown> => ({ ...(current ?? {}), [TIME_ZONE_KEY]: timeZone });

/** The settings blob without the workspace's own zone, so the owner's applies again. */
export const withoutWorkspaceTimeZone = (
  current: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null => {
  if (!(current && TIME_ZONE_KEY in current)) return current ?? null;
  const { [TIME_ZONE_KEY]: _zone, ...rest } = current;
  return rest;
};

/** What the loader needs of a workspace repository, so tests can hand in a stub. */
export interface WorkspaceZoneSource {
  findOne(options: {
    where: { id: string };
    select: Record<string, unknown>;
    relations: Record<string, boolean>;
  }): Promise<{
    settings?: Record<string, unknown> | null;
    owner?: { timeZone?: string | null } | null;
  } | null>;
}

const ZONE_CACHE_MS = 60_000;
const ZONE_CACHE_MAX = 500;
type ZoneEntries = { generation: number; zones: Map<string, { zone: string; until: number }> };
const zoneCache = new WeakMap<object, ZoneEntries>();
let generation = 0;

/** Forgets every cached zone: after a workspace or its owner changed theirs, and between specs. */
export function resetWorkspaceZoneCache(): void {
  generation += 1;
}

/**
 * The zone of a workspace by id: its setting, else its owner's profile zone, else UTC.
 * A short per-workspace cache keeps a request that cuts many days from asking each time;
 * a failed read is thrown and never cached.
 */
export async function loadWorkspaceTimeZone(
  workspaces: WorkspaceZoneSource,
  workspaceId: string,
): Promise<string> {
  let entries = zoneCache.get(workspaces);
  if (!entries || entries.generation !== generation) {
    entries = { generation, zones: new Map() };
    zoneCache.set(workspaces, entries);
  }
  const hit = entries.zones.get(workspaceId);
  if (hit && hit.until > Date.now()) {
    return hit.zone;
  }
  const workspace = await workspaces.findOne({
    where: { id: workspaceId },
    select: { id: true, settings: true, owner: { id: true, timeZone: true } },
    relations: { owner: true },
  });
  const zone = workspaceTimeZone(workspace, workspace?.owner?.timeZone);
  if (entries.zones.size >= ZONE_CACHE_MAX) entries.zones.clear();
  entries.zones.set(workspaceId, { zone, until: Date.now() + ZONE_CACHE_MS });
  return zone;
}

/** The workspace's zone, UTC only when it cannot be read at all (no repository, a failed query). */
export async function zoneOrUtc(
  workspaces: WorkspaceZoneSource | null | undefined,
  workspaceId: string,
): Promise<string> {
  if (!workspaces) return 'UTC';
  return loadWorkspaceTimeZone(workspaces, workspaceId).catch(() => 'UTC');
}

/** Today on the workspace's calendar; every call in a request asks the same cached zone. */
export async function workspaceToday(
  workspaces: WorkspaceZoneSource | null | undefined,
  workspaceId: string,
  now: Date = new Date(),
): Promise<Day> {
  return todayInZone(await zoneOrUtc(workspaces, workspaceId), now);
}

/** What the currency lookup needs of a workspace repository. */
export interface WorkspaceCurrencySource {
  findOne(options: {
    where: { id: string };
    select: { currency: true };
  }): Promise<{ currency?: string | null } | null>;
}

const currencyCache = new WeakMap<
  object,
  { generation: number; codes: Map<string, { code: string | null; until: number }> }
>();

/**
 * What a row with no currency is in: the workspace's own, or null when it cannot be read (the
 * caller then decides, usually the currency the screen converts to). A write passes `strict`: a
 * failed read throws instead of reading as "no currency", so nothing is saved on a guess.
 */
export async function loadCurrency(
  workspaces: WorkspaceCurrencySource | undefined,
  workspaceId: string,
  strict = false,
): Promise<string | null> {
  if (!workspaces) return null;
  let entries = currencyCache.get(workspaces);
  if (!entries || entries.generation !== generation) {
    entries = { generation, codes: new Map() };
    currencyCache.set(workspaces, entries);
  }
  const hit = entries.codes.get(workspaceId);
  // A write never trusts the cache: what it stores must be the currency as of now.
  if (!strict && hit && hit.until > Date.now()) return hit.code;
  // A failed read is never cached: it throws for a write and reads as unknown for the rest.
  let workspace: Awaited<ReturnType<WorkspaceCurrencySource['findOne']>> | undefined;
  try {
    workspace = await workspaces.findOne({
      where: { id: workspaceId },
      select: { currency: true },
    });
  } catch (error) {
    if (strict) throw error;
    return null;
  }
  const code = currencyCodeOrDefault(workspace?.currency, '') || null;
  if (entries.codes.size >= ZONE_CACHE_MAX) entries.codes.clear();
  entries.codes.set(workspaceId, { code, until: Date.now() + ZONE_CACHE_MS });
  return code;
}
