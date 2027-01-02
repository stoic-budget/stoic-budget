import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileHead } from '@/modules/webhooks/webhook-receipt-type';

describe('fileHead', () => {
  const uploads = fs.mkdtempSync(path.join(os.tmpdir(), 'receipt-type-uploads-'));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'receipt-type-outside-'));
  const previous = process.env.UPLOADS_DIR;

  beforeAll(() => {
    process.env.UPLOADS_DIR = uploads;
  });
  afterAll(() => {
    process.env.UPLOADS_DIR = previous;
    fs.rmSync(uploads, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  });

  it('reads the first bytes of an uploaded file', async () => {
    const file = path.join(uploads, 'acme-photo');
    fs.writeFileSync(file, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]));

    expect([...(await fileHead(file))]).toEqual([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
  });

  it('reads nothing from a path outside the uploads directory', async () => {
    const file = path.join(outside, 'acme-photo');
    fs.writeFileSync(file, Buffer.from([0xff, 0xd8, 0xff]));

    expect((await fileHead(file)).length).toBe(0);
    expect((await fileHead(path.join(uploads, '..', path.basename(outside), 'acme-photo'))).length).toBe(0);
  });
});
