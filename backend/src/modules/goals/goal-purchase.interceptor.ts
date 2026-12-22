import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { mergeMap, type Observable } from 'rxjs';
import type { AuthenticatedRequest } from '../../common/interfaces/authenticated-request.interface';
import { PRIVATE_PLACEHOLDER } from '../../common/utils/transaction-privacy.util';
import { GoalPurchaseService } from './goal-purchase.service';

interface Movement {
  note: string | null;
  transaction: {
    id: string;
    statementId: string | null;
    receiptId: string | null;
    counterpartyName: string;
  } | null;
}

interface GoalAnswer {
  id: string;
  completedAt: Date | null;
  contributions?: Movement[];
}

const isGoal = (value: unknown): value is GoalAnswer =>
  typeof value === 'object' && value !== null && 'completedAt' in value;

/**
 * What a goal answer says about transactions, as the caller may read them: a
 * goal marked done carries its purchase, and a movement made of another
 * member's private row keeps its amount and day but not what it was.
 */
@Injectable()
export class GoalPurchaseInterceptor implements NestInterceptor {
  constructor(private readonly purchaseService: GoalPurchaseService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    return next.handle().pipe(mergeMap(value => this.decorate(value, request)));
  }

  private async decorate(value: unknown, request: AuthenticatedRequest): Promise<unknown> {
    const answers = Array.isArray(value) ? value : [value];
    const goals = answers.filter(isGoal);
    const workspaceId = request.workspace?.id;
    if (goals.length === 0 || !workspaceId) {
      return value;
    }
    const viewer = request.workspaceMemberId ?? null;
    const purchases = await this.purchaseService.purchases(
      workspaceId,
      goals.filter(goal => goal.completedAt).map(goal => goal.id),
      viewer,
    );
    const hidden = await this.purchaseService.privateToOthers(
      workspaceId,
      goals.flatMap(goal => goal.contributions?.flatMap(row => row.transaction?.id ?? []) ?? []),
      viewer,
    );
    const shown = answers.map(answer => {
      if (!isGoal(answer)) return answer;
      const purchase = purchases.get(answer.id);
      return {
        ...answer,
        ...(purchase && { purchase }),
        ...(answer.contributions && {
          contributions: answer.contributions.map(row => redactMovement(row, hidden)),
        }),
      };
    });
    return Array.isArray(value) ? shown : shown[0];
  }
}

function redactMovement(row: Movement, hidden: Set<string>): Movement {
  if (!(row.transaction && hidden.has(row.transaction.id))) {
    return row;
  }
  return {
    ...row,
    note: null,
    transaction: {
      ...row.transaction,
      statementId: null,
      receiptId: null,
      counterpartyName: PRIVATE_PLACEHOLDER,
    },
  };
}
