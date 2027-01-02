// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  firstRefusal,
  getApiErrorMessage,
  getTranslatedApiError,
  readBlobError,
  translatedApiError,
} from './api-error';
import documents from './api-errors/documents.content';
import apiErrors from './apiErrors.content';
import { LOCALE_COOKIE_NAME } from './locale';

const ru = (content: { content: unknown }, code: string): string =>
  (content.content as Record<string, { translation: Record<string, string> }>)[code].translation.ru;

const failure = (code: string, message: string) => ({
  isAxiosError: true,
  response: { status: 404, data: { error: { code, message } } },
});

describe('getApiErrorMessage', () => {
  afterEach(() => {
    document.cookie = `${LOCALE_COOKIE_NAME}=; max-age=0`;
  });

  it('translates a code from any error dictionary, not only apiErrors', () => {
    document.cookie = `${LOCALE_COOKIE_NAME}=ru`;

    expect(getApiErrorMessage(failure('STORAGE_FILE_NOT_FOUND', 'File not found'))).toBe(
      ru(documents, 'STORAGE_FILE_NOT_FOUND'),
    );
    expect(getApiErrorMessage(failure('TABLE_NOT_FOUND', 'Table not found'))).toBe(
      ru(apiErrors, 'TABLE_NOT_FOUND'),
    );
  });

  it('says a throttled request in words, not with the server class name (#1784)', () => {
    document.cookie = `${LOCALE_COOKIE_NAME}=ru`;

    const throttled = failure('TOO_MANY_REQUESTS', 'ThrottlerException: Too Many Requests');
    expect(getApiErrorMessage(throttled)).toBe(ru(apiErrors, 'TOO_MANY_REQUESTS'));
    expect(ru(apiErrors, 'TOO_MANY_REQUESTS')).toBe(
      'Слишком много попыток. Подождите минуту и попробуйте снова',
    );
  });

  it("falls back to the backend's English text for a code no dictionary knows", () => {
    document.cookie = `${LOCALE_COOKIE_NAME}=ru`;

    expect(getApiErrorMessage(failure('SOMETHING_NEW', 'Something new went wrong'))).toBe(
      'Something new went wrong',
    );
  });
});

describe('a too-large amount (#1725)', () => {
  const tooLarge = (currency: string, max: string) => ({
    isAxiosError: true,
    response: {
      status: 400,
      data: {
        error: {
          code: 'AMOUNT_TOO_LARGE',
          message: `The amount is too large: at most ${currency} ${max}`,
          params: { field: 'amount', currency, max },
        },
      },
    },
  });

  it('names the currency and the limit, formatted, to the last minor unit', () => {
    document.cookie = `${LOCALE_COOKIE_NAME}=en`;

    expect(getApiErrorMessage(tooLarge('KWD', '999999999999.999'))).toMatch(
      /^The amount is too large: at most KWD\s999,999,999,999\.999$/,
    );
    expect(getApiErrorMessage(tooLarge('EUR', '9000000000000'))).toBe(
      'The amount is too large: at most €9,000,000,000,000',
    );
    document.cookie = `${LOCALE_COOKIE_NAME}=; max-age=0`;
  });

  it("says so for the schema's refusal too, which names it only in the issues", () => {
    document.cookie = `${LOCALE_COOKIE_NAME}=en`;
    const refused = (issue: string) => {
      const error = failure('REQUEST_INVALID', 'The request is invalid');
      Object.assign(error.response.data.error, { details: { issues: [issue] } });
      return error;
    };

    expect(getApiErrorMessage(refused('amount: The amount is too large'))).toBe(
      'The amount is too large',
    );
    expect(getTranslatedApiError(refused('debit: The amount is too large'), 'x')).toBe(
      'The amount is too large',
    );
    expect(getApiErrorMessage(refused('amount: Expected a number'))).toBe('The request is invalid');
    document.cookie = `${LOCALE_COOKIE_NAME}=; max-age=0`;
  });
});

describe('translatedApiError', () => {
  afterEach(() => {
    document.cookie = `${LOCALE_COOKIE_NAME}=; max-age=0`;
  });

  it("names the server's reason in the reader's language, or keeps the general message", () => {
    document.cookie = `${LOCALE_COOKIE_NAME}=ru`;
    const forbidden = failure('STATEMENTS_EDIT_FORBIDDEN', 'Not enough permissions to edit statements');

    expect(translatedApiError(forbidden, 'Could not save')).toBe(
      ru(apiErrors, 'STATEMENTS_EDIT_FORBIDDEN'),
    );
    expect(translatedApiError(failure('SOMETHING_NEW', 'Internal wording'), 'Could not save')).toBe(
      'Could not save',
    );
    expect(translatedApiError(new Error('Network Error'), 'Could not save')).toBe('Could not save');
  });

  it('reads the first refused request of a batch', () => {
    document.cookie = `${LOCALE_COOKIE_NAME}=ru`;
    const results: PromiseSettledResult<unknown>[] = [
      { status: 'fulfilled', value: undefined },
      { status: 'rejected', reason: failure('STATEMENTS_EDIT_FORBIDDEN', 'No') },
    ];

    expect(firstRefusal(results, 'Could not save')).toBe(ru(apiErrors, 'STATEMENTS_EDIT_FORBIDDEN'));
  });
});

describe('readBlobError', () => {
  it('opens the JSON error a blob request failed with, so its message and code are read', async () => {
    const body = { error: { code: 'NOT_A_KNOWN_CODE', message: 'No rate for GBP' } };
    const error = {
      isAxiosError: true,
      message: 'Request failed with status code 422',
      response: { status: 422, data: new Blob([JSON.stringify(body)]) },
    };

    expect(getApiErrorMessage(error)).toBe('Request failed with status code 422');
    expect(getApiErrorMessage(await readBlobError(error))).toBe('No rate for GBP');
  });

  it('leaves a body that is not JSON, and errors that carry no blob, as they were', async () => {
    const notJson = {
      isAxiosError: true,
      message: 'Request failed with status code 500',
      response: { status: 500, data: new Blob(['<html>']) },
    };
    const plain = new Error('offline');

    expect(getApiErrorMessage(await readBlobError(notJson))).toBe('Request failed with status code 500');
    expect(await readBlobError(plain)).toBe(plain);
  });
});
