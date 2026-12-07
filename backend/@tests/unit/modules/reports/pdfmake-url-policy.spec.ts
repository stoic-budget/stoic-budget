import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { loadPdfMake } from '../../../../src/modules/reports/report-document.util';

describe('loadPdfMake', () => {
  const hits: string[] = [];
  let server: Server;
  let base: string;

  beforeAll(async () => {
    server = createServer((request, response) => {
      hits.push(request.url ?? '');
      response.end('x');
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(() => {
    server.close();
  });

  it('downloads nothing a document names', async () => {
    const pdfMake = await loadPdfMake();
    const document = { content: ['x'], attachments: { a: { src: `${base}/attachment` } } };

    await expect(pdfMake.createPdf(document).getBuffer()).rejects.toThrow(
      'denied by resource access policy',
    );
    expect(hits).toEqual([]);
  });
});
