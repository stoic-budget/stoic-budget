import { Stream } from 'node:stream';
import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { mergeMap, type Observable } from 'rxjs';
import type { DataSource } from 'typeorm';
import { hideMixedTotals } from './helpers/mixed-totals';

type Totalled = { id: string };

const isData = (value: unknown): value is object =>
  typeof value === 'object' &&
  value !== null &&
  !(value instanceof Date || value instanceof Stream || value instanceof StreamableFile) &&
  !ArrayBuffer.isView(value);

/** Every record in an answer that carries a statement's totals, at any depth. */
export function statementsIn(value: unknown, seen = new Set<object>()): Totalled[] {
  if (!isData(value) || seen.has(value)) return [];
  seen.add(value);
  const found: Totalled[] = [];
  const record = value as Record<string, unknown>;
  if ('totalDebit' in record && 'totalCredit' in record && typeof record.id === 'string') {
    found.push(record as unknown as Totalled);
  }
  for (const child of Object.values(record)) {
    if (typeof child === 'object') found.push(...statementsIn(child, seen));
  }
  return found;
}

/**
 * A statement leaves the API from many places (its page, writes, storage, a row's relation):
 * whichever it is, a mixed-currency one says no total, by the rule of the documents list.
 */
@Injectable()
export class MixedTotalsInterceptor implements NestInterceptor {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      mergeMap(async value => {
        await hideMixedTotals(this.dataSource.manager, statementsIn(value));
        return value;
      }),
    );
  }
}
