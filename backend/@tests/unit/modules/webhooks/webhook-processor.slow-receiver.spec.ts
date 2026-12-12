import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebhookProcessorService } from '../../../../src/modules/webhooks/services/webhook-processor.service';

vi.mock('../../../../src/common/utils/egress-url.util', async () => {
  const nodeHttp = await import('node:http');
  const nodeHttps = await import('node:https');
  return {
    assertPublicEgressUrl: vi.fn().mockResolvedValue(undefined),
    createPublicEgressHttpAgents: vi.fn(() => ({
      httpAgent: new nodeHttp.Agent(),
      httpsAgent: new nodeHttps.Agent(),
    })),
  };
});

describe('WebhookProcessorService with a receiver that never finishes its answer', () => {
  let server: http.Server;
  let url: string;
  let respond: (res: http.ServerResponse) => void;
  const timers: NodeJS.Timeout[] = [];

  beforeAll(async () => {
    server = http.createServer((_req, res) => respond(res));
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/hook`;
  });

  afterAll(async () => {
    timers.forEach(clearInterval);
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  });

  const post = (deadlineMs: number) =>
    (new (WebhookProcessorService as any)({}, {}, {}) as any).postWithPinnedDns(
      url,
      '{}',
      { 'Content-Type': 'application/json' },
      deadlineMs,
    ) as Promise<{ status: number; body: string }>;

  // The socket's idle timeout never fires on a body that trickles, and one stuck
  // request kept `running` true: no webhook went out again until a restart.
  it('gives up at the deadline even while bytes keep arriving', async () => {
    respond = res => {
      res.writeHead(200);
      timers.push(setInterval(() => res.write('.'), 20));
    };

    await expect(post(300)).rejects.toThrow(/timed out/);
  });

  it('answers as soon as it has the part of the body it keeps', async () => {
    respond = res => {
      res.writeHead(200);
      res.write('x'.repeat(5000));
      timers.push(setInterval(() => res.write('.'), 20));
    };

    const result = await post(5000);

    expect(result.status).toBe(200);
    expect(result.body).toHaveLength(4096);
  });
});
