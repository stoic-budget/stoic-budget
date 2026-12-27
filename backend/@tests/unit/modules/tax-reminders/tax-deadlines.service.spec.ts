import type { Mock } from 'vitest';
import { createRepoMock } from '../../../helpers/create-repo-mock';
import {
  daysBetween,
  type TaxDeadline,
  type TaxDeadlineSource,
} from '@/modules/tax-reminders/tax-deadline-source';
import { TaxDeadlinesService } from '@/modules/tax-reminders/tax-deadlines.service';
import { APP_NAME } from '../../../../src/common/brand';

/**
 * The open-source build has no deadline source, so it lists nothing. With one
 * (a paid edition), the service lists its returns, marks those filed
 * elsewhere and sends each reminder once. The returns below are made up: the
 * rules behind real due dates belong to the source.
 */
describe('TaxDeadlinesService', () => {
  let workspaceRepo: ReturnType<typeof createRepoMock>;
  let settingsRepo: ReturnType<typeof createRepoMock>;
  let events: { emit: Mock };
  let workspace: Record<string, unknown>;
  let holidaysFor: Mock;

  // A quarterly VAT return due 12 October 2026 and an annual one due 2 August 2027.
  const vatReturn = (today: string, done = false): TaxDeadline => ({
    kind: 'vat_return',
    periodStart: '2026-07-01',
    periodEnd: '2026-09-30',
    dueDate: '2026-10-12',
    daysLeft: daysBetween(today, '2026-10-12'),
    done,
    filedElsewhere: false,
    returnName: 'Example VAT return',
    basis: 'statute',
    checkedAt: '2026-10-10',
  });
  const incomeTaxReturn = (today: string): TaxDeadline => ({
    kind: 'income_tax',
    periodStart: '2026-01-01',
    periodEnd: '2026-12-31',
    dueDate: '2027-08-02',
    daysLeft: daysBetween(today, '2027-08-02'),
    done: false,
    filedElsewhere: false,
    returnName: 'Example income tax return',
    basis: 'statute',
    checkedAt: '2026-10-10',
  });

  const serviceWith = (source?: TaxDeadlineSource) =>
    new TaxDeadlinesService(
      workspaceRepo as never,
      settingsRepo as never,
      events as never,
      { holidaysFor } as never,
      source,
    );
  const sourceOf = (...make: Array<(today: string) => TaxDeadline>): TaxDeadlineSource => ({
    deadlinesFor: vi.fn(async (_workspace, _country, today: string) => make.map(item => item(today))),
  });

  beforeEach(() => {
    workspace = { id: 'ws-1', settings: null, taxJurisdiction: { code: 'DE' } };
    workspaceRepo = createRepoMock();
    workspaceRepo.findOne.mockImplementation(async () => workspace);
    workspaceRepo.find.mockResolvedValue([{ id: 'ws-1' }]);
    settingsRepo = createRepoMock();
    settingsRepo.findOne.mockResolvedValue(null);
    settingsRepo.save.mockImplementation(async (row: unknown) => row);
    events = { emit: vi.fn() };
    holidaysFor = vi.fn(async () => new Set(['2026-10-03']));
  });

  describe('without a deadline source', () => {
    it('lists nothing, says so, and sweeps no workspace', async () => {
      const service = serviceWith();

      expect(service.available).toBe(false);
      expect(await service.getUpcoming('ws-1', '2026-10-05')).toEqual([]);
      await service.remindAll();
      expect(workspaceRepo.find).not.toHaveBeenCalled();
      expect(events.emit).not.toHaveBeenCalled();
    });
  });

  describe('getUpcoming', () => {
    it("hands the source the workspace, its country, today and the country's holidays", async () => {
      const source = sourceOf(vatReturn);
      const service = serviceWith(source);

      expect(service.available).toBe(true);
      await service.getUpcoming('ws-1', '2026-10-05');

      expect(source.deadlinesFor).toHaveBeenCalledWith(workspace, 'DE', '2026-10-05', expect.any(Set));
      expect(holidaysFor).toHaveBeenCalledWith('DE', [2025, 2026, 2027]);
    });

    it("lists the source's returns in due-date order", async () => {
      const deadlines = await serviceWith(sourceOf(incomeTaxReturn, vatReturn)).getUpcoming(
        'ws-1',
        '2026-10-05',
      );
      expect(deadlines.map(item => item.kind)).toEqual(['vat_return', 'income_tax']);
    });

    it('lists nothing for a workspace without a tax country', async () => {
      workspace.taxJurisdiction = null;
      const source = sourceOf(vatReturn);
      expect(await serviceWith(source).getUpcoming('ws-1', '2026-10-05')).toEqual([]);
      expect(source.deadlinesFor).not.toHaveBeenCalled();
    });
  });

  describe('remindWorkspace', () => {
    it('sends the week-before reminder of a VAT return once', async () => {
      const service = serviceWith(sourceOf(vatReturn));
      const first = await service.remindWorkspace('ws-1', '2026-10-05');
      settingsRepo.findOne.mockResolvedValue(settingsRepo.save.mock.calls[0][0]);
      const second = await service.remindWorkspace('ws-1', '2026-10-05');

      expect(first).toBe(1);
      expect(second).toBe(0);
      expect(events.emit).toHaveBeenCalledWith(
        'tax.deadline.upcoming',
        expect.objectContaining({ kind: 'vat_return', dueDate: '2026-10-12', daysLeft: 7 }),
      );
    });

    it('sends the day-before reminder after the week-before one', async () => {
      settingsRepo.findOne.mockResolvedValue({ config: { sent: ['vat_return:2026-09-30:7'] } });
      await serviceWith(sourceOf(vatReturn)).remindWorkspace('ws-1', '2026-10-11');
      expect(events.emit).toHaveBeenCalledWith(
        'tax.deadline.upcoming',
        expect.objectContaining({ daysLeft: 1 }),
      );
    });

    it('says once that a return was missed, and then stops', async () => {
      const service = serviceWith(sourceOf(vatReturn));
      expect(await service.remindWorkspace('ws-1', '2026-10-13')).toBe(1);
      expect(events.emit.mock.calls[0][1]).toMatchObject({ daysLeft: -1 });

      events.emit.mockClear();
      settingsRepo.findOne.mockResolvedValue(null);
      // Long past the deadline nothing more is sent.
      expect(await service.remindWorkspace('ws-1', '2026-10-25')).toBe(0);
    });

    it("judges the due date by the workspace's own day, not the server's (#2021)", async () => {
      // The 07:00 UTC sweep on 13 October is still 21:00 on the due day in Honolulu.
      vi.useFakeTimers({ now: new Date('2026-10-13T07:00:00Z'), toFake: ['Date'] });
      try {
        workspace.settings = { timeZone: 'Pacific/Honolulu' };
        workspaceRepo.manager = { getRepository: () => workspaceRepo };
        const service = serviceWith(sourceOf(vatReturn));

        const [q3] = await service.getUpcoming('ws-1');
        expect(q3.daysLeft).toBe(0);
        // The day-before reminder was already sent: nothing is due yet, and nothing says "missed".
        settingsRepo.findOne.mockResolvedValue({ config: { sent: ['vat_return:2026-09-30:1'] } });
        expect(await service.remindWorkspace('ws-1')).toBe(0);
        expect(events.emit).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it('reminds a month ahead about another kind of return', async () => {
      const service = serviceWith(sourceOf(incomeTaxReturn));

      expect(await service.remindWorkspace('ws-1', '2027-07-03')).toBe(1);
      expect(events.emit).toHaveBeenCalledWith(
        'tax.deadline.upcoming',
        expect.objectContaining({ kind: 'income_tax', daysLeft: 30 }),
      );
    });

    it('sends nothing for a return the source calls done', async () => {
      const service = serviceWith(sourceOf(today => vatReturn(today, true)));
      expect(await service.remindWorkspace('ws-1', '2026-10-05')).toBe(0);
      expect(events.emit).not.toHaveBeenCalled();
    });

    it('sweeps every workspace when a source is there', async () => {
      const source = sourceOf(vatReturn);
      await serviceWith(source).remindAll();
      expect(source.deadlinesFor).toHaveBeenCalledTimes(1);
    });
  });

  describe(`filed outside ${APP_NAME}`, () => {
    it('counts a return marked as filed elsewhere as done, and sends no reminder for it', async () => {
      settingsRepo.findOne.mockResolvedValue({
        config: { sent: [], filedElsewhere: ['vat_return:2026-09-30'] },
      });
      const service = serviceWith(sourceOf(vatReturn));

      const [q3] = await service.getUpcoming('ws-1', '2026-10-05');
      expect(q3).toMatchObject({ done: true, filedElsewhere: true });
      expect(await service.remindWorkspace('ws-1', '2026-10-05')).toBe(0);
    });

    it('stores the mark beside the sent reminders, and takes it back', async () => {
      settingsRepo.findOne.mockResolvedValue({ config: { sent: ['vat_return:2026-09-30:7'] } });
      const service = serviceWith(sourceOf(vatReturn));

      await service.setFiledElsewhere('ws-1', 'vat_return', '2026-09-30', true);
      expect(settingsRepo.save.mock.calls[0][0].config).toEqual({
        sent: ['vat_return:2026-09-30:7'],
        filedElsewhere: ['vat_return:2026-09-30'],
      });

      settingsRepo.findOne.mockResolvedValue({ config: settingsRepo.save.mock.calls[0][0].config });
      await service.setFiledElsewhere('ws-1', 'vat_return', '2026-09-30', false);
      expect(settingsRepo.save.mock.calls[1][0].config.filedElsewhere).toEqual([]);
    });

    it('retires the reminders for the period once it is marked as filed', async () => {
      const service = serviceWith(sourceOf(vatReturn));
      await service.setFiledElsewhere('ws-1', 'vat_return', '2026-09-30', true);
      await service.setFiledElsewhere('ws-1', 'vat_return', '2026-09-30', false);

      const resolved = events.emit.mock.calls.filter(([name]) => name === 'tax.deadline.resolved');
      expect(resolved).toEqual([
        [
          'tax.deadline.resolved',
          { workspaceId: 'ws-1', kind: 'vat_return', periodEnd: '2026-09-30' },
        ],
      ]);
    });
  });
});
