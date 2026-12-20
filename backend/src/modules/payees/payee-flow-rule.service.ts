import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import type { PayeeChangeResult, PayeeFlowRule } from '../../contracts';
import { ActorType, AuditAction, EntityType } from '../../entities/audit-event.entity';
import { Payee } from '../../entities/payee.entity';
import { AuditService } from '../audit/audit.service';
import { countPayeeRowChanges, isAddressPayee, setPayeeRows } from './payee-flow-rule';

/** The payee card's and the drawer's switch: count every transfer with this address, or stop. */
@Injectable()
export class PayeeFlowRuleService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
  ) {}

  async get(workspaceId: string, payeeId: string): Promise<PayeeFlowRule> {
    const manager = this.dataSource.manager;
    const payee = await findPayee(manager, workspaceId, payeeId);
    const isAddress = await isAddressPayee(manager, workspaceId, payee.id);
    const willChange =
      isAddress || payee.countsAsFlow
        ? await countPayeeRowChanges(manager, workspaceId, payee.id, !payee.countsAsFlow)
        : 0;
    return { countsAsFlow: payee.countsAsFlow, isAddress, willChange };
  }

  /**
   * Turns the rule on or off and carries it onto the payee's rows at once.
   * Only an address's payee takes it; turning it off is always allowed (an
   * address split off a payee leaves the flag behind). Repeating the call
   * changes nothing.
   */
  async set(
    workspaceId: string,
    userId: string,
    payeeId: string,
    countsAsFlow: boolean,
  ): Promise<PayeeChangeResult> {
    const changed = await this.dataSource.transaction(async manager => {
      // One switch at a time per payee, so two clicks never leave rows and payee apart.
      const payee = await findPayee(manager, workspaceId, payeeId, true);
      if (countsAsFlow && !(await isAddressPayee(manager, workspaceId, payee.id))) {
        throw new BadRequestException(appError('PAYEE_FLOW_RULE_NOT_ADDRESS'));
      }
      await manager.update(Payee, { id: payee.id, workspaceId }, { countsAsFlow });
      return {
        before: payee.countsAsFlow,
        ids: await setPayeeRows(manager, workspaceId, payee.id, countsAsFlow),
      };
    });
    if (changed.before !== countsAsFlow || changed.ids.length > 0) {
      await this.auditService.createEvent({
        workspaceId,
        actorType: ActorType.USER,
        actorId: userId,
        entityType: EntityType.PAYEE,
        entityId: payeeId,
        action: AuditAction.UPDATE,
        diff: { before: { countsAsFlow: changed.before }, after: { countsAsFlow } },
        meta: { transactions: changed.ids.length },
      });
    }
    return { updated: changed.ids.length };
  }
}

async function findPayee(
  manager: EntityManager,
  workspaceId: string,
  id: string,
  lock = false,
): Promise<Payee> {
  const payee = await manager.findOne(Payee, {
    where: { id, workspaceId },
    ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
  });
  if (!payee) {
    throw new NotFoundException(appError('PAYEE_NOT_FOUND'));
  }
  return payee;
}
