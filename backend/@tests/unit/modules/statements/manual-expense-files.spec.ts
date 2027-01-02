import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { resolveUploadsDir } from '@/common/utils/uploads.util';
import { ManualExpenseService } from '@/modules/statements/manual-expense.service';

// What comes before the files is not what these tests are about.
vi.mock('@/modules/statements/statement-access', () => ({
  ensureCanEditStatements: vi.fn(async () => undefined),
}));
vi.mock('@/modules/statements/statement-accounts', async importOriginal => ({
  ...(await importOriginal<object>()),
  assertAccountCurrency: vi.fn(async () => undefined),
}));
vi.mock('@/modules/statements/manual-expense-input', () => ({
  readManualExpenseInput: vi.fn(async () => ({ currency: 'EUR', merchant: 'ACME Store' })),
}));
// Stops the expense right after its files are ready, to look at what is on disk.
const stop = vi.hoisted(() => new Error('stop after the files'));
vi.mock('@/common/utils/file-hash.util', () => ({
  calculateFileHash: vi.fn(async () => {
    throw stop;
  }),
}));

const fixtures = path.join(__dirname, '../../../fixtures/images');
const heic = fs.readFileSync(path.join(fixtures, 'acme-receipt.heic'));

describe('ManualExpenseService files', () => {
  const service = new ManualExpenseService(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  let dir: string;
  const sent = (name: string, bytes: Buffer, mimetype: string) => {
    const filePath = path.join(dir, `${randomUUID()}${path.extname(name)}`);
    fs.writeFileSync(filePath, bytes);
    return {
      originalname: name,
      mimetype,
      size: bytes.length,
      filename: path.basename(filePath),
      path: filePath,
    } as Express.Multer.File;
  };
  const create = (files: Express.Multer.File[]) =>
    service.create({
      user: { id: 'user-1' } as never,
      workspaceId: 'workspace-1',
      payload: {} as never,
      files,
    });

  beforeEach(() => {
    dir = path.join(resolveUploadsDir(), `manual-expense-${randomUUID()}`);
    fs.mkdirSync(dir, { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('keeps only the JPEG made from a HEIC photo: an expense has room for one file', async () => {
    const iphone = sent('IMG_0001.HEIC', heic, 'image/heic');

    await expect(create([iphone])).rejects.toBe(stop);

    expect(fs.readdirSync(dir)).toEqual([path.basename(iphone.path)]);
    expect(iphone.path).toMatch(/\.jpg$/);
  });

  it('leaves nothing on disk when a later file is refused', async () => {
    const iphone = sent('IMG_0001.HEIC', heic, 'image/heic');
    const broken = sent('IMG_0002.HEIC', heic.subarray(0, 400), 'image/heic');

    await expect(create([iphone, broken])).rejects.toMatchObject({
      response: { code: 'FILE_HEIC_UNSUPPORTED' },
    });

    expect(fs.readdirSync(dir)).toEqual([]);
  });
});
