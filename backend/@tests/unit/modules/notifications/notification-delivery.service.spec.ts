import type { Mock } from 'vitest';
import { appError } from '@/common/errors/app-error';
import {
  NotificationDigestMode,
  NotificationPreference,
} from '@/entities/notification-preference.entity';
import { Notification } from '@/entities/notification.entity';
import { User } from '@/entities/user.entity';
import { MailerService } from '@/modules/mailer/mailer.service';
import { NotificationDeliveryService } from '@/modules/notifications/notification-delivery.service';
import { PushService } from '@/modules/push/push.service';
import { TelegramService } from '@/modules/telegram/telegram.service';
import { BadRequestException } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';

describe('NotificationDeliveryService', () => {
  let service: NotificationDeliveryService;
  let mailerService: { send: Mock; isConfigured: Mock };
  let telegramService: { sendPlainMessage: Mock };
  let notificationRepository: { update: Mock; createQueryBuilder: Mock };
  let preferenceRepository: { findOne: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };

  const user = {
    id: 'u1',
    email: 'user@example.com',
    telegramChatId: '555',
    timeZone: 'Europe/Moscow',
  } as User;

  const notification = {
    id: 'n1',
    title: 'Statement uploaded',
    message: 'Anna uploaded a statement',
    workspaceId: 'ws-b',
    pendingChannels: [],
  } as unknown as Notification;

  const preference = (over: Partial<NotificationPreference> = {}) =>
    ({
      id: 'p1',
      userId: 'u1',
      digestMode: NotificationDigestMode.INSTANT,
      quietHoursStart: null,
      quietHoursEnd: null,
      lastDigestAt: null,
      ...over,
    }) as NotificationPreference;

  beforeEach(async () => {
    mailerService = { send: vi.fn(async () => true), isConfigured: vi.fn(async () => true) };
    telegramService = { sendPlainMessage: vi.fn(async () => ({ messageId: '1' })) };
    notificationRepository = { update: vi.fn(), createQueryBuilder: vi.fn() };
    preferenceRepository = { findOne: vi.fn(), update: vi.fn() };

    const testingModule: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationDeliveryService,
        { provide: getRepositoryToken(Notification), useValue: notificationRepository },
        {
          provide: getRepositoryToken(NotificationPreference),
          useValue: preferenceRepository,
        },
        { provide: getRepositoryToken(User), useValue: { findOne: vi.fn() } },
        { provide: MailerService, useValue: mailerService },
        { provide: TelegramService, useValue: telegramService },
        { provide: PushService, useValue: { sendToUser: vi.fn(async () => true), isEnabled: () => true } },
      ],
    }).compile();

    service = testingModule.get(NotificationDeliveryService);
  });

  describe('isDeferred', () => {
    // 2026-08-21T23:30Z is 02:30 in Moscow — inside a 22:00-07:00 window.
    const night = new Date(Date.UTC(2026, 7, 21, 23, 30));
    const noon = new Date(Date.UTC(2026, 7, 21, 9, 0));

    it('sends instantly outside quiet hours', () => {
      const prefs = preference({ quietHoursStart: 22, quietHoursEnd: 7 });
      expect(service.isDeferred(prefs, user, noon)).toBe(false);
    });

    it('defers during quiet hours', () => {
      const prefs = preference({ quietHoursStart: 22, quietHoursEnd: 7 });
      expect(service.isDeferred(prefs, user, night)).toBe(true);
    });

    it('defers everything when a digest mode is set', () => {
      const prefs = preference({ digestMode: NotificationDigestMode.DAILY });
      expect(service.isDeferred(prefs, user, noon)).toBe(true);
    });
  });

  describe('weekly digest', () => {
    const weekly = preference({ digestMode: NotificationDigestMode.WEEKLY });
    // Monday by the UTC calendar; for someone in Los Angeles it is Sunday, 16:10.
    const mondayUtc = new Date('2026-06-01T00:10:00Z');
    const isDue = (localHour: number, localWeekday: number): boolean =>
      (service as any).isDigestDue(weekly, mondayUtc, localHour, localWeekday);

    it('goes out on the user\'s Monday morning, whatever day it is in UTC', () => {
      expect(isDue(16, 0)).toBe(false);
      expect(isDue(9, 1)).toBe(true);
      expect(isDue(8, 1)).toBe(false);
    });
  });

  describe('daily digest slot', () => {
    // Moscow is UTC+3, so its 09:00 is 06:00 UTC: each check below answers the other way if the
    // slot were read on the server's UTC clock. Yesterday's digest went at 09:00 Moscow time.
    const lastDigestAt = new Date('2026-12-21T06:00:00Z');
    const flush = async (now: Date, arrivedAt: Date, over: Partial<NotificationPreference> = {}) => {
      const daily = preference({ digestMode: NotificationDigestMode.DAILY, lastDigestAt, ...over });
      preferenceRepository.findOne.mockResolvedValue(daily);
      (service as any).userRepository.findOne.mockResolvedValue(user);
      const pending = [{ ...notification, pendingChannels: ['email'], createdAt: arrivedAt }];
      const qb: Record<string, Mock> = {};
      for (const step of ['where', 'andWhere', 'orderBy', 'limit']) qb[step] = vi.fn(() => qb);
      qb.getMany = vi.fn(async () => pending);
      notificationRepository.createQueryBuilder.mockReturnValue(qb);
      await (service as any).flushForRecipient(user.id, now);
    };

    it('keeps what came in after an empty morning for the next morning (#1900)', async () => {
      const arrivedAt = new Date('2026-12-22T08:00:00Z'); // 11:00 in Moscow, 08:00 UTC
      await flush(new Date('2026-12-22T09:00:00Z'), arrivedAt); // 12:00 in Moscow
      expect(mailerService.send).not.toHaveBeenCalled();

      await flush(new Date('2026-12-23T06:00:00Z'), arrivedAt); // 09:00 the next morning
      expect(mailerService.send).toHaveBeenCalledTimes(1);
    });

    it('takes what comes in while the morning sweep runs', async () => {
      // 09:00:30 in Moscow, half a minute into the 09:00 sweep.
      await flush(new Date('2026-12-22T06:00:00Z'), new Date('2026-12-22T06:00:30Z'));
      expect(mailerService.send).toHaveBeenCalledTimes(1);
    });

    it('opens the slot when quiet hours end after 09:00', async () => {
      // Quiet 22:00-10:00 Moscow time; the item came at 09:20, the first sweep allowed is 10:00.
      const quiet = { quietHoursStart: 22, quietHoursEnd: 10 };
      await flush(new Date('2026-12-22T07:00:00Z'), new Date('2026-12-22T06:20:00Z'), quiet);
      expect(mailerService.send).toHaveBeenCalledTimes(1);
    });
  });

  describe('deliver', () => {
    it('sends over both channels and reports nothing failed', async () => {
      const failed = await service.deliver(notification, user, ['email', 'telegram']);

      expect(failed).toEqual([]);
      expect(mailerService.send).toHaveBeenCalledWith(
        expect.objectContaining({ to: 'user@example.com', subject: 'Statement uploaded' }),
      );
      // The workspace the notification is about picks the SMTP server, not the
      // recipient's home workspace.
      expect(mailerService.send).toHaveBeenCalledWith(
        expect.objectContaining({ workspaceId: 'ws-b' }),
      );
      expect(telegramService.sendPlainMessage).toHaveBeenCalledWith(
        '555',
        expect.stringContaining('Statement uploaded'),
        user,
      );
    });

    it('reports email as failed when SMTP is not configured', async () => {
      mailerService.send.mockResolvedValueOnce(false);

      await expect(service.deliver(notification, user, ['email'])).resolves.toEqual(['email']);
    });

    it('reports the channel as failed when the transport throws', async () => {
      telegramService.sendPlainMessage.mockRejectedValueOnce(new Error('bot blocked'));

      await expect(service.deliver(notification, user, ['telegram'])).resolves.toEqual([
        'telegram',
      ]);
    });

    it('drops telegram silently when the user never linked a chat', async () => {
      const unlinked = { ...user, telegramChatId: null } as User;

      await expect(service.deliver(notification, unlinked, ['telegram'])).resolves.toEqual([]);
      expect(telegramService.sendPlainMessage).not.toHaveBeenCalled();
    });

    it('keeps going when one channel fails so the other still arrives', async () => {
      mailerService.send.mockResolvedValueOnce(false);

      const failed = await service.deliver(notification, user, ['email', 'telegram']);

      expect(failed).toEqual(['email']);
      expect(telegramService.sendPlainMessage).toHaveBeenCalled();
    });
  });

  describe('digest', () => {
    const item = (id: string, workspaceId: string) =>
      ({
        id,
        title: `Title ${id}`,
        message: `Message ${id}`,
        workspaceId,
        pendingChannels: ['email'],
      }) as unknown as Notification;
    const sendDigest = (pending: Notification[]) =>
      (
        service as unknown as {
          sendDigest: (p: Notification[], u: User, pref: NotificationPreference) => Promise<void>;
        }
      ).sendDigest(pending, user, preference({ digestMode: NotificationDigestMode.DAILY }));

    it("mails each workspace's notifications through that workspace's server", async () => {
      await sendDigest([item('n1', 'ws-a'), item('n2', 'ws-b'), item('n3', 'ws-a')]);

      expect(mailerService.send).toHaveBeenCalledTimes(2);
      expect(mailerService.send).toHaveBeenCalledWith(
        expect.objectContaining({ workspaceId: 'ws-a', text: expect.stringContaining('Title n3') }),
      );
      expect(mailerService.send).toHaveBeenCalledWith(
        expect.objectContaining({ workspaceId: 'ws-b', text: '• Title n2\n  Message n2' }),
      );
      expect(notificationRepository.update).toHaveBeenCalledWith(['n1', 'n2', 'n3'], {
        pendingChannels: [],
      });
    });

    it('does not mail a workspace again when only another one failed', async () => {
      mailerService.send.mockImplementation(async ({ workspaceId }) => workspaceId === 'ws-a');

      await sendDigest([item('n1', 'ws-a'), item('n2', 'ws-b')]);

      expect(notificationRepository.update).toHaveBeenCalledTimes(1);
      expect(notificationRepository.update).toHaveBeenCalledWith(['n1'], { pendingChannels: [] });
    });

    it('keeps the workspaces already mailed when a later mail server throws', async () => {
      mailerService.send.mockImplementation(async ({ workspaceId }) => {
        if (workspaceId === 'ws-b') {
          throw new Error('connection refused');
        }
        return true;
      });

      await sendDigest([item('n1', 'ws-a'), item('n2', 'ws-b')]);

      expect(notificationRepository.update).toHaveBeenCalledTimes(1);
      expect(notificationRepository.update).toHaveBeenCalledWith(['n1'], { pendingChannels: [] });
    });

    it('clears the mail even when Telegram throws, and waits for the next digest', async () => {
      telegramService.sendPlainMessage.mockRejectedValueOnce(new Error('bot blocked'));
      const both = { ...item('n1', 'ws-a'), pendingChannels: ['email', 'telegram'] } as unknown as Notification;

      await sendDigest([both]);

      expect(notificationRepository.update).toHaveBeenCalledWith(['n1'], { pendingChannels: ['telegram'] });
      expect(preferenceRepository.update).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ lastDigestAt: expect.any(Date) }),
      );
    });

    it('sends each channel only what still waits for it', async () => {
      mailerService.send.mockResolvedValue(false);
      const mailOnly = { ...item('n1', 'ws-a'), pendingChannels: ['email'] } as unknown as Notification;
      const both = { ...item('n2', 'ws-a'), pendingChannels: ['email', 'telegram'] } as unknown as Notification;

      await sendDigest([mailOnly, both]);

      const [, text] = telegramService.sendPlainMessage.mock.calls[0];
      expect(text).toContain('Title n2');
      expect(text).not.toContain('Title n1');
    });

    it('lets nothing wait for mail when the workspace has no mail server', async () => {
      mailerService.isConfigured.mockResolvedValue(false);

      await sendDigest([item('n1', 'ws-a')]);

      expect(mailerService.send).not.toHaveBeenCalled();
      expect(notificationRepository.update).toHaveBeenCalledWith(['n1'], { pendingChannels: [] });
    });

    it('does not try again within the period when the mail could not go out', async () => {
      mailerService.send.mockResolvedValue(false);

      await sendDigest([item('n1', 'ws-a')]);

      expect(notificationRepository.update).not.toHaveBeenCalled();
      expect(preferenceRepository.update).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ lastDigestAt: expect.any(Date) }),
      );
    });
  });

  describe('channels that can never work', () => {
    it('drops email when the workspace has no mail server', async () => {
      mailerService.isConfigured.mockResolvedValue(false);
      mailerService.send.mockResolvedValue(false);

      await expect(service.deliver(notification, user, ['email'])).resolves.toEqual([]);
      expect(mailerService.send).not.toHaveBeenCalled();
    });

    it('drops push when the server has no VAPID keys', async () => {
      const push = (service as any).pushService;
      push.isEnabled = () => false;
      push.sendToUser.mockResolvedValue(false);

      await expect(service.deliver(notification, user, ['push'])).resolves.toEqual([]);
    });

    it.each([
      'Forbidden: bot was blocked by the user',
      'Bad Request: chat not found',
    ])('drops Telegram after "%s"', async reason => {
      telegramService.sendPlainMessage.mockRejectedValueOnce(
        new BadRequestException(appError('TELEGRAM_API_ERROR', { reason })),
      );

      await expect(service.deliver(notification, user, ['telegram'])).resolves.toEqual([]);
    });
  });

  describe('a long Telegram digest', () => {
    const items = Array.from({ length: 120 }, (_, index) => ({
      ...notification,
      id: `n${index}`,
      title: `Notice ${index}`,
      message: 'A sentence that takes up a fair part of one message. '.repeat(2),
      pendingChannels: ['telegram'],
    }));
    const send = () =>
      (service as any).sendDigest(items, user, preference({ digestMode: NotificationDigestMode.DAILY }));
    const cleared = () => notificationRepository.update.mock.calls.flatMap(call => call[0]);

    it('goes out in messages Telegram accepts, with every item in one of them', async () => {
      await send();

      const texts = telegramService.sendPlainMessage.mock.calls.map(call => call[1] as string);
      expect(texts.length).toBeGreaterThan(1);
      expect(Math.max(...texts.map(text => text.length))).toBeLessThanOrEqual(4096);
      for (const item of items) expect(texts.join('\n')).toContain(`• ${item.title}\n`);
      expect(cleared()).toHaveLength(items.length);
    });

    it('does not send again what already went out when a later message fails', async () => {
      telegramService.sendPlainMessage
        .mockResolvedValueOnce({ messageId: '1' })
        .mockRejectedValue(new Error('timeout'));

      await send();

      const first = telegramService.sendPlainMessage.mock.calls[0][1] as string;
      expect(cleared().length).toBeGreaterThan(0);
      expect(cleared().length).toBeLessThan(items.length);
      for (const id of cleared()) expect(first).toContain(`• Notice ${id.slice(1)}\n`);
    });
  });
});
