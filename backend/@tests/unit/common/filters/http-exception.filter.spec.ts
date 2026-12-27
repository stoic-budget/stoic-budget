import { type ArgumentsHost, HttpException, Logger } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { QueryFailedError } from 'typeorm';
import { HttpExceptionFilter } from '@/common/filters/http-exception.filter';

const queryFailed = (code: string, message: string) =>
  new QueryFailedError(
    'INSERT INTO t VALUES ($1)',
    [],
    Object.assign(new Error(message), { code }),
  );

function respond(
  exception: unknown,
  headers: Record<string, string> = {},
): { status: number; body: { error: Record<string, unknown> } } {
  const json = vi.fn();
  const status = vi.fn((_code: number) => ({ json }));
  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status, getHeader: (name: string) => headers[name] }),
      getRequest: () => ({ url: '/probe', method: 'POST' }),
    }),
  } as unknown as ArgumentsHost;
  new HttpExceptionFilter().catch(exception, host);
  return { status: status.mock.calls[0][0], body: json.mock.calls[0][0] };
}

describe('HttpExceptionFilter', () => {
  beforeAll(() => Logger.overrideLogger(false));

  it('answers the throttler in words, not with its class name (#1784)', () => {
    const { status, body } = respond(new ThrottlerException());
    expect(status).toBe(429);
    expect(body.error).toMatchObject({
      code: 'TOO_MANY_REQUESTS',
      message: 'Too many attempts. Wait a minute and try again.',
    });
    expect(JSON.stringify(body)).not.toContain('ThrottlerException');
  });

  it("names a longer wait when the limit's window is longer than a minute", () => {
    const { body } = respond(new ThrottlerException(), { 'Retry-After': '3600' });
    expect(body.error.message).toBe('Too many attempts. Try again in 60 minutes.');
  });

  it('keeps the text of a 429 that is not the throttler', () => {
    const { body } = respond(new HttpException('Try again in 10 minutes', 429));
    expect(body.error.message).toBe('Try again in 10 minutes');
  });

  it('answers a value Postgres refused with a 400, without the database message', () => {
    for (const [code, message] of [
      ['22003', 'numeric field overflow'],
      ['22001', 'value too long for type character varying(10)'],
      ['22P02', 'invalid input syntax for type uuid: "abc"'],
      ['22008', 'date/time field value out of range: "9392-25-97"'],
    ]) {
      const { status, body } = respond(queryFailed(code, message));
      expect(status).toBe(400);
      expect(body.error).toMatchObject({
        code: 'BAD_REQUEST',
        message: 'A value is out of range or malformed',
      });
      expect(JSON.stringify(body)).not.toContain(message);
    }
  });

  it('answers a foreign key the request broke: 409 on a delete, 400 on a write', () => {
    const inUse = respond(
      queryFailed(
        '23503',
        'update or delete on table "clients" violates foreign key constraint "FK_invoices_client" on table "invoices"',
      ),
    );
    expect(inUse.status).toBe(409);
    expect(inUse.body.error.message).toBe('The record is still in use');

    const missing = respond(
      queryFailed(
        '23503',
        'insert or update on table "budgets" violates foreign key constraint "FK_budgets_category"',
      ),
    );
    expect(missing.status).toBe(400);
    expect(missing.body.error.message).toBe('It refers to a record that does not exist');
  });

  it('answers a unique violation nobody caught with a 409, without the constraint', () => {
    const message =
      'duplicate key value violates unique constraint "UQ_clients_workspace_name"';
    const { status, body } = respond(queryFailed('23505', message));
    expect(status).toBe(409);
    expect(body.error).toMatchObject({
      code: 'CONFLICT',
      message: 'A record with these values already exists',
    });
    expect(JSON.stringify(body)).not.toContain('UQ_clients_workspace_name');
  });

  it('still answers other database failures with a 500', () => {
    const { status, body } = respond(queryFailed('40001', 'could not serialize access'));
    expect(status).toBe(500);
    expect(body.error).toMatchObject({ code: 'INTERNAL_SERVER_ERROR' });
  });

  it('keeps the token of a public link out of what it logs', () => {
    const token = 'shareTokenForClientOne_0123456789ab';
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    for (const [url, route] of [
      [`/public/invoices/${token}/pdf`, '/public/invoices/:token/pdf'],
      [`/storage/shared/${token}`, '/storage/shared/:token'],
    ]) {
      const host = {
        switchToHttp: () => ({
          getResponse: () => ({ status: () => ({ json: vi.fn() }) }),
          getRequest: () => ({ url, method: 'GET', baseUrl: '', route: { path: route } }),
        }),
      } as unknown as ArgumentsHost;
      new HttpExceptionFilter().catch(new Error('boom'), host);
      new HttpExceptionFilter().catch(queryFailed('22003', 'numeric field overflow'), host);
    }
    const lines = JSON.stringify([error.mock.calls, warn.mock.calls]);
    expect(lines).toContain('/public/invoices/:token/pdf');
    expect(lines).toContain('/storage/shared/:token');
    expect(lines).not.toContain(token);
    error.mockRestore();
    warn.mockRestore();
  });
});
