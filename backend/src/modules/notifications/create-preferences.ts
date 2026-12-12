import type { Repository } from 'typeorm';
import type { NotificationPreference } from '../../entities/notification-preference.entity';
import { isUniqueViolation } from '../insights/insight-data';

/** Two first reads at once both try to create the row: the one that loses reads the winner's. */
export async function createPreferences(
  preferences: Repository<NotificationPreference>,
  userId: string,
): Promise<NotificationPreference> {
  try {
    return await preferences.save(preferences.create({ userId }));
  } catch (error) {
    const winner = isUniqueViolation(error)
      ? await preferences.findOne({ where: { userId } })
      : null;
    if (!winner) throw error;
    return winner;
  }
}
