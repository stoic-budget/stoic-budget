import { existsSync, promises as fs, readdirSync, readlinkSync } from 'node:fs';
import { createServer, get, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Response } from 'express';
import { DocumentArchiveController } from '../../../../src/modules/statements/document-archive.controller';
import type { DocumentArchiveService } from '../../../../src/modules/statements/document-archive.service';

/** Cancelling a download over a real connection, at the moments the build itself does not see. */
describe('DocumentArchiveController', () => {
  // More than a connection buffers, so the download is still under way when it is cancelled.
  const SIZE = 30_000_000;
  let folder: string;
  let server: Server | undefined;

  const build = vi.fn(async () => {
    const file = path.join(folder, 'documents.zip');
    await fs.writeFile(file, Buffer.alloc(SIZE));
    return { folder, file, missing: 2 };
  });
  const controller = new DocumentArchiveController({ build } as unknown as DocumentArchiveService);
  const answer = (res: unknown) =>
    controller.exportDocuments({ receiptIds: [], statementIds: [] }, 'w', 'm', res as Response);

  const listen = async (handler: Parameters<typeof createServer>[1]) => {
    const started = createServer(handler);
    server = started;
    await new Promise<void>(resolve => started.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(started.address() as AddressInfo).port}`;
  };
  const openFiles = () =>
    readdirSync('/proc/self/fd').filter(fd => {
      try {
        return readlinkSync(`/proc/self/fd/${fd}`).startsWith(folder);
      } catch {
        return false;
      }
    });

  beforeEach(async () => {
    build.mockClear();
    folder = await fs.mkdtemp(path.join(os.tmpdir(), 'archive-controller-'));
  });
  afterEach(async () => {
    server?.closeAllConnections();
    server?.close();
    await fs.rm(folder, { recursive: true, force: true });
  });

  it('sends the whole file, says how many are missing and removes it', async () => {
    const url = await listen((_req, res) => void answer(res));
    const response = await fetch(url);
    expect(response.headers.get('x-missing-files')).toBe('2');
    expect((await response.arrayBuffer()).byteLength).toBe(SIZE);
    await vi.waitFor(() => expect(existsSync(folder)).toBe(false));
  });

  it('builds nothing for a person who left before it began', async () => {
    let handled: Promise<void> | undefined;
    const url = await listen((_req, res) => {
      res.once('close', () => setImmediate(() => (handled = answer(res))));
      request.destroy();
    });
    const request = get(url).on('error', () => undefined);
    await vi.waitFor(() => expect(handled).toBeDefined());
    await handled;
    expect(build).not.toHaveBeenCalled();
  });

  // Linux lists a process's open files; elsewhere there is nothing to look at.
  it.runIf(existsSync('/proc/self/fd'))(
    'lets go of the file when the download is cancelled half way',
    async () => {
      const url = await listen((_req, res) => void answer(res));
      const response = await new Promise<IncomingMessage>((resolve, reject) => {
        get(url, resolve).on('error', reject);
      });
      response.on('error', () => undefined);
      expect(openFiles()).toHaveLength(1);
      response.destroy();
      await vi.waitFor(() => expect(existsSync(folder)).toBe(false));
      await vi.waitFor(() => expect(openFiles()).toEqual([]));
    },
  );
});
