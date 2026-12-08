import { InvoiceAgeingService } from '@/modules/invoices/invoice-ageing.service';

/** The ageing report asked at an instant, with the workspace's zone; returns the day sent to SQL. */
async function dayUsed(settings: Record<string, unknown> | null, asOf: Date) {
  const query = vi.fn(async () => []);
  const service = new InvoiceAgeingService(
    { query } as any,
    { findOne: vi.fn(async () => ({ settings, owner: null })) } as any,
  );
  await service.report('ws-1', asOf);
  return (query.mock.calls[0] as unknown as unknown[][])[1][0];
}

describe('InvoiceAgeingService day', () => {
  const lateEvening = new Date('2026-03-29T23:30:00Z');

  it('is the UTC day when the workspace has no zone', async () => {
    expect(await dayUsed(null, lateEvening)).toBe('2026-03-29');
  });

  it('is the workspace day when it has one, a day past the UTC cut', async () => {
    expect(await dayUsed({ timeZone: 'Europe/Berlin' }, lateEvening)).toBe('2026-03-30');
  });
});
