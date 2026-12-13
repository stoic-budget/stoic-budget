import type { Logger } from '@nestjs/common';
import { toEnum } from '../../common/effect/to-enum';
import type { UpdateMyPreferencesBody } from '../../contracts';
import { AuditAction, EntityType } from '../../entities/audit-event.entity';
import {
  DateFormatPreference,
  ThemePreference,
  UiDensity,
  type User,
} from '../../entities/user.entity';
import type { AuditService } from '../audit/audit.service';
import { recordSecurityEvent } from '../auth/security-audit.util';

/** Writes onto the user each preference the body names; what it leaves out stays. */
export function applyMyPreferences(user: User, dto: UpdateMyPreferencesBody): void {
  if (dto.name != null) {
    user.name = dto.name.trim();
  }
  if (dto.locale != null) {
    user.locale = dto.locale;
  }
  if (dto.timeZone !== undefined) {
    const tz = dto.timeZone;
    user.timeZone = tz === null ? null : String(tz).trim() || null;
  }
  if (dto.themePreference != null) {
    user.themePreference = toEnum(ThemePreference, dto.themePreference);
  }
  if (dto.mapStylePreference !== undefined) {
    const style = dto.mapStylePreference;
    user.mapStylePreference = style === null ? null : String(style).trim() || null;
  }
  if (dto.dateFormat != null) {
    user.dateFormat = toEnum(DateFormatPreference, dto.dateFormat);
  }
  if (dto.firstDayOfWeek !== undefined) {
    user.firstDayOfWeek = dto.firstDayOfWeek;
  }
  if (dto.uiDensity != null) {
    user.uiDensity = toEnum(UiDensity, dto.uiDensity);
  }
  for (const flag of ['reduceMotion', 'showDailyQuote', 'roundAmounts'] as const) {
    if (dto[flag] != null) {
      user[flag] = dto[flag];
    }
  }
}

/** The profile fields the audit log shows; look-and-feel switches (theme, density…) stay out. */
const AUDITED_FIELDS = ['name', 'locale', 'dateFormat'] as const;

/**
 * Logs a change of name, language or date format into the person's
 * home workspace, like every other account event (#1391). Nothing changed, nothing logged.
 */
export async function recordPreferencesChanged(
  auditService: AuditService,
  logger: Logger,
  before: Pick<User, (typeof AUDITED_FIELDS)[number]>,
  after: User,
): Promise<void> {
  const changed = AUDITED_FIELDS.filter(field => before[field] !== after[field]);
  if (changed.length === 0) return;
  await recordSecurityEvent(auditService, logger, {
    workspaceId: after.workspaceId,
    actorId: after.id,
    entityType: EntityType.USER,
    entityId: after.id,
    action: AuditAction.UPDATE,
    diff: {
      before: Object.fromEntries(changed.map(field => [field, before[field]])),
      after: Object.fromEntries(changed.map(field => [field, after[field]])),
    },
  });
}
