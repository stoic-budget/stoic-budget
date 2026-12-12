import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { mergeMap, type Observable } from 'rxjs';
import type { DataSource } from 'typeorm';
import type { AuthenticatedRequest } from '../../common/interfaces/authenticated-request.interface';
import { hideMixedTotals } from './helpers/mixed-totals';

type Totalled = { id: string };

const isTotalled = (value: unknown): value is Totalled =>
  typeof value === 'object' &&
  value !== null &&
  'totalDebit' in value &&
  'totalCredit' in value &&
  'id' in value &&
  typeof value.id === 'string';

/**
 * The statements an answer holds where a statement contract puts them: the answer itself, a list,
 * its `data` or its `statement`. Nothing deeper is read: JSON stored in a record is not ours.
 */
export function statementsIn(answer: unknown): Totalled[] {
  const { data, statement } = (answer ?? {}) as Record<string, unknown>;
  return [answer, data, statement].flat().filter(isTotalled);
}

/**
 * For the statement controllers: a write answers the stored row, and a mixed-currency statement
 * says no total there, by the rule of the documents list.
 */
@Injectable()
export class MixedTotalsInterceptor implements NestInterceptor {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const { workspace } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    return next.handle().pipe(
      mergeMap(async value => {
        if (workspace) {
          await hideMixedTotals(this.dataSource.manager, workspace.id, statementsIn(value));
        }
        return value;
      }),
    );
  }
}
