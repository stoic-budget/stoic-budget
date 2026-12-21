import axios, { AxiosHeaders, type AxiosRequestConfig } from 'axios';
import { describe, expect, it } from 'vitest';
import { withMultipartBody } from './multipart-request';

/** A client set up like the app's (a JSON default), whose adapter hands back what it would send. */
function clientCapturing(sent: AxiosRequestConfig[]) {
  const client = axios.create({ headers: { 'Content-Type': 'application/json' } });
  client.interceptors.request.use(withMultipartBody);
  client.defaults.adapter = async config => {
    sent.push(config);
    return { data: null, status: 200, statusText: 'OK', headers: {}, config };
  };
  return client;
}

const contentType = (config: AxiosRequestConfig) =>
  String(AxiosHeaders.from(config.headers as AxiosHeaders).get('Content-Type') ?? '');

describe('withMultipartBody', () => {
  it('sends a form as a form, not as JSON', async () => {
    const sent: AxiosRequestConfig[] = [];
    const form = new FormData();
    form.append('file', new Blob(['archive']), 'backup.zip');
    form.append('password', 'example-passphrase');

    await clientCapturing(sent).post('/backups/import/preview', form);

    expect(sent[0].data).toBeInstanceOf(FormData);
    expect(contentType(sent[0])).not.toMatch(/json/);
  });

  it('keeps JSON for an ordinary body', async () => {
    const sent: AxiosRequestConfig[] = [];

    await clientCapturing(sent).post('/budgets', { name: 'Groceries' });

    expect(sent[0].data).toBe('{"name":"Groceries"}');
    expect(contentType(sent[0])).toMatch(/json/);
  });
});
