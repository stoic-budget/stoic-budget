/// <reference types="vitest/globals" />

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { removeStatementFile } from '@/modules/statements/statement-file-removal.util';

describe('removeStatementFile', () => {
  const logger = { error: vi.fn() };
  let filePath: string;

  beforeEach(() => {
    filePath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'statement-')), 'example.pdf');
    fs.writeFileSync(filePath, 'pdf');
  });

  const statement = () => ({ id: 'statement-1', workspaceId: 'workspace-1', filePath });
  /** Statements that count `others`, beside receipts that name the file or not. */
  const repositories = (others: number, receiptNamesIt = false) => {
    const receipts = { exists: vi.fn(async () => receiptNamesIt) };
    return {
      receipts,
      statements: { count: vi.fn(async () => others), manager: { getRepository: () => receipts } },
    };
  };

  it('keeps a file another statement still reads, in any workspace (a version copy too)', async () => {
    const { statements } = repositories(1);

    await removeStatementFile(statements as never, statement(), logger as never);

    expect(fs.existsSync(filePath)).toBe(true);
    expect(statements.count).toHaveBeenCalledWith({
      where: { filePath, id: expect.anything() },
    });
  });

  it('deletes a file no other statement reads', async () => {
    const { statements } = repositories(0);

    await removeStatementFile(statements as never, statement(), logger as never);

    expect(fs.existsSync(filePath)).toBe(false);
  });

  it("keeps a scan's photo its receipt still points at (#639)", async () => {
    const { statements, receipts } = repositories(0, true);

    await removeStatementFile(statements as never, statement(), logger as never);

    expect(fs.existsSync(filePath)).toBe(true);
    // fileStillNamed's own question; receipts have no soft delete, so it changes nothing here.
    expect(receipts.exists).toHaveBeenCalledWith({
      where: { attachmentPaths: expect.objectContaining({ value: [filePath] }) },
      withDeleted: true,
    });
  });

  it('keeps the file when asking about receipts fails', async () => {
    const { statements, receipts } = repositories(0);
    receipts.exists.mockRejectedValueOnce(new Error('connection lost'));

    await removeStatementFile(statements as never, statement(), logger as never);

    expect(fs.existsSync(filePath)).toBe(true);
  });
});
