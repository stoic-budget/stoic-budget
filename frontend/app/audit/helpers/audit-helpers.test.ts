// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import documents from '@/app/lib/api-errors/documents.content';
import { LOCALE_COOKIE_NAME } from '@/app/lib/locale';
import { getErrorMessage } from './audit-helpers';

const ru = (code: string): string =>
  (documents.content as unknown as Record<string, { translation: Record<string, string> }>)[code]
    .translation.ru;

describe('getErrorMessage', () => {
  afterEach(() => {
    document.cookie = `${LOCALE_COOKIE_NAME}=; max-age=0`;
  });

  it('says why an undo was refused, in the reader language, not axios English', () => {
    document.cookie = `${LOCALE_COOKIE_NAME}=ru`;
    const refused = {
      isAxiosError: true,
      message: 'Request failed with status code 409',
      response: {
        status: 409,
        data: {
          error: { code: 'TRANSACTION_CHANGE_NOT_UNDOABLE', message: 'Change cannot be undone' },
        },
      },
    };

    expect(getErrorMessage({ error: refused, fallback: 'Rollback failed' })).toBe(
      ru('TRANSACTION_CHANGE_NOT_UNDOABLE'),
    );
  });

  it('falls back when there is nothing to say', () => {
    expect(getErrorMessage({ error: null, fallback: 'Rollback failed' })).toBe('Rollback failed');
  });
});
