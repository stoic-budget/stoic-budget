import type { Repository } from 'typeorm';
import { ActorType } from '../../entities/audit-event.entity';
import type { User } from '../../entities/user.entity';
import type { CreateAuditEventDto } from './interfaces/audit-event.interface';

/** The name an audit entry shows for who wrote it: what the caller gave, else the user's e-mail or name. */
export async function resolveActorLabel(
  dto: Pick<CreateAuditEventDto, 'actorLabel' | 'actorType' | 'actorId'>,
  users: Repository<User>,
): Promise<string> {
  if (dto.actorLabel?.trim()) {
    return dto.actorLabel.trim();
  }

  if (dto.actorType === ActorType.USER && dto.actorId) {
    const user = await users.findOne({
      where: { id: dto.actorId },
      select: { id: true, email: true, name: true },
    });
    return user?.email || user?.name || 'User';
  }

  if (dto.actorType === ActorType.INTEGRATION) {
    return 'Integration';
  }

  if (dto.actorType === ActorType.AI) {
    return 'AI assistant';
  }

  return 'System';
}
