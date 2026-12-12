import { resetWorkspaceZoneCache } from '@/common/utils/workspace-time-zone.util';
import { clockDate, clockToday } from '@/common/utils/workspace-clock.util';
import { Invoice, InvoiceRecurrenceInterval } from '@/entities/invoice.entity';
import { CryptoService } from '@/modules/crypto/crypto.service';
import { todayFor } from '@/modules/exchange-rates/day-converter';
import { CreditNotesService } from '@/modules/invoices/credit-notes.service';
import { InvoiceAgeingService } from '@/modules/invoices/invoice-ageing.service';
import { InvoiceRemindersService } from '@/modules/invoices/invoice-reminders.service';
import { InvoicesScheduler } from '@/modules/invoices/invoices.scheduler';
import { findOverdue } from '@/modules/payables/payable-sweep';
import { TransactionsOverviewService } from '@/modules/transactions/services/transactions-overview.service';

/**
 * One instant, two calendars: 23:30 UTC on 29 March is already 30 March in Berlin. Every service
 * below reads "today" for the workspace, so all of them must land on the 30th, and a workspace
 * without a zone stays on the UTC day.
 */
const INSTANT = new Date('2026-03-29T23:30:00Z');
const UTC_DAY = '2026-03-29';
const BERLIN_DAY = '2026-03-30';

/** A workspace repository answering with `settings`; reached through `manager`, as the helpers do. */
function workspaceRepo(settings: Record<string, unknown> | null) {
  return { findOne: vi.fn(async () => ({ settings, owner: null })) };
}

/** Any repository stub whose manager hands out that workspace repository. */
function repoWith(settings: Record<string, unknown> | null, extra: Record<string, unknown> = {}) {
  return { ...extra, manager: { getRepository: () => workspaceRepo(settings) } };
}

const BERLIN = { timeZone: 'Europe/Berlin' };

beforeEach(() => {
  resetWorkspaceZoneCache();
  vi.useFakeTimers().setSystemTime(INSTANT);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('the workspace day on the server', () => {
  it('is the UTC day without a zone and the workspace day with one', async () => {
    expect(await clockToday(repoWith(null), 'ws-none')).toBe(UTC_DAY);
    expect(await clockToday(repoWith(BERLIN), 'ws-berlin')).toBe(BERLIN_DAY);
  });

  it('is UTC when the workspace cannot be read, and that failure is not remembered', async () => {
    const failing = { manager: { getRepository: () => ({ findOne: vi.fn().mockRejectedValue(new Error('down')) }) } };
    expect(await clockToday(failing, 'ws-flaky')).toBe(UTC_DAY);
    expect(await clockToday(repoWith(BERLIN), 'ws-flaky')).toBe(BERLIN_DAY);
  });

  it('is a local-midnight Date of that day for the period helpers', async () => {
    const date = await clockDate(repoWith(BERLIN), 'ws-berlin');
    expect([date.getFullYear(), date.getMonth() + 1, date.getDate()]).toEqual([2026, 3, 30]);
  });

  it('is read once per workspace, not once per call', async () => {
    const workspaces = workspaceRepo(BERLIN);
    const repo = { manager: { getRepository: () => workspaces } };
    await clockToday(repo, 'ws-cached');
    await clockToday(repo, 'ws-cached');
    expect(workspaces.findOne).toHaveBeenCalledTimes(1);
  });

  it('follows a change of the zone after the cache is cleared', async () => {
    expect(await clockToday(repoWith(null), 'ws-moved')).toBe(UTC_DAY);
    resetWorkspaceZoneCache();
    expect(await clockToday(repoWith(BERLIN), 'ws-moved')).toBe(BERLIN_DAY);
  });
});

describe('services that report the same workspace day', () => {
  it('invoice ageing', async () => {
    const query = vi.fn(async () => []);
    await new InvoiceAgeingService({ query } as never, workspaceRepo(BERLIN) as never).report('ws-1');
    expect((query.mock.calls[0] as unknown as unknown[][])[1][0]).toBe(BERLIN_DAY);
  });

  it('invoice reminders count days from the workspace day', async () => {
    const service = Object.create(InvoiceRemindersService.prototype) as Record<string, unknown>;
    service.workspaceRepository = workspaceRepo(BERLIN);
    const days: string[] = [];
    service.openInvoices = async () => [{ id: 'i' }];
    service.offsetFor = (_invoice: unknown, _offsets: unknown, day: string) => {
      days.push(day);
      return null;
    };
    await (service as never as InvoiceRemindersService).runForWorkspace(
      { workspaceId: 'ws-1', reminderOffsets: [0] } as never,
      INSTANT,
    );
    expect(days).toEqual([BERLIN_DAY]);
  });

  it('the recurring-invoice scheduler issues what is due on the workspace day, not before', async () => {
    const template = {
      id: 't1',
      workspaceId: 'ws-1',
      isRecurring: true,
      recurrenceInterval: InvoiceRecurrenceInterval.MONTHLY,
      nextIssueDate: BERLIN_DAY,
      recurrenceEndDate: null,
    } as Invoice;
    const find = vi.fn(async () => [template]);
    const scheduler = new InvoicesScheduler(repoWith(BERLIN, { find }) as never, {} as never, {} as never);
    const generateOne = vi.spyOn(scheduler as never, 'generateOne').mockResolvedValue(undefined as never);

    await scheduler.generateRecurringInvoices();
    expect(generateOne).toHaveBeenCalledTimes(1);

    // The same template in a UTC workspace is due tomorrow: not yet.
    resetWorkspaceZoneCache();
    generateOne.mockClear();
    const utcScheduler = new InvoicesScheduler(repoWith(null, { find }) as never, {} as never, {} as never);
    const utcGenerate = vi.spyOn(utcScheduler as never, 'generateOne').mockResolvedValue(undefined as never);
    await utcScheduler.generateRecurringInvoices();
    expect(utcGenerate).not.toHaveBeenCalled();
  });

  it('the day converter', async () => {
    const rates = { workspaceTimeZone: vi.fn(async () => 'Europe/Berlin') };
    expect(await todayFor(rates as never, 'ws-1')).toBe(BERLIN_DAY);
    expect(await todayFor({} as never, 'ws-1')).toBe(UTC_DAY);
  });

  it('the transactions overview converts its fallback day at the workspace day', async () => {
    const getRateOrNull = vi.fn(async () => 1);
    const service = new TransactionsOverviewService(
      {} as never,
      {} as never,
      { getRateOrNull, workspaceTimeZone: async () => 'Europe/Berlin' } as never,
      workspaceRepo(BERLIN) as never,
    );
    vi.spyOn(service as never, 'flowGroups').mockResolvedValue([] as never);
    vi.spyOn(service as never, 'monthCounts').mockResolvedValue([] as never);
    vi.spyOn(service as never, 'walletNames').mockResolvedValue(new Map() as never);
    const monthCounts = vi.spyOn(service as never, 'monthCounts');
    await service.getOverview('ws-1', { convertTo: 'EUR', owner: { kind: 'all' } } as never, null);
    expect(monthCounts.mock.calls[0][2]).toBe('Europe/Berlin');
  });

  it('the crypto summary window counts back from the workspace day', async () => {
    const service = Object.create(CryptoService.prototype) as Record<string, unknown>;
    service.holdingsService = {
      getWorkspaceTimeZone: async () => 'Europe/Berlin',
      getHoldings: async () => ({ holdings: [], unpriced: [] }),
    };
    service.getWorkspaceCurrency = async () => 'EUR';
    service.walletRepo = { count: async () => 0, find: async () => [] };
    service.getPortfolioChangeSinceYesterday = async () => null;
    const getFlows = vi.fn(async () => ({ income: 0, expense: 0, missingRates: [] }));
    service.getFlows = getFlows;
    await (service as never as CryptoService).getSummary('ws-1', 30);
    expect(getFlows.mock.calls[0][2]).toMatchObject({ since: '2026-02-28' });
  });

  it('a credit note without an issue date is dated the workspace day', async () => {
    const service = Object.create(CreditNotesService.prototype) as Record<string, unknown>;
    service.creditNoteRepository = repoWith(BERLIN);
    let issued: unknown;
    const manager = {
      getRepository: () => ({
        create: (value: { issueDate: string }) => {
          issued = value.issueDate;
          return value;
        },
        save: async (value: unknown) => value,
      }),
    };
    service.payables = { inPaymentTransaction: (work: (m: unknown) => unknown) => work(manager) };
    service.resolveApplications = async () => [{ invoice: { clientId: 'c', currency: 'EUR' } }];
    service.nextCreditNoteNumber = async () => 'CN-1';
    service.copyLines = async () => {
      throw new Error('stop after the note is built');
    };
    await (service as never as CreditNotesService).create('ws-1', 'u1', {} as never).catch(() => undefined);
    expect(issued).toBe(BERLIN_DAY);
  });

  it('the overdue sweep judges each bill on its own workspace day', async () => {
    const bill = { workspaceId: 'ws-1', dueDate: new Date('2026-03-29T00:00:00Z') };
    const query = { where: vi.fn().mockReturnThis(), andWhere: vi.fn().mockReturnThis(), getMany: async () => [bill] };
    const berlin = repoWith(BERLIN, { createQueryBuilder: () => query });
    expect(await findOverdue(berlin as never)).toEqual([bill]);

    resetWorkspaceZoneCache();
    const utc = repoWith(null, { createQueryBuilder: () => query });
    expect(await findOverdue(utc as never)).toEqual([]);
  });
});
