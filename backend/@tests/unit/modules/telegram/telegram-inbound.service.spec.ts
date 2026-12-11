import type { User } from '@/entities/user.entity';
import { TelegramService } from '@/modules/telegram/telegram.service';

/**
 * What the bot does with things that are not commands: a receipt photo, an
 * expense typed as text, and the delete button under its own replies.
 */
function createService(
  options: {
    users?: Partial<User>[];
    /** The sender's role (and toggles) in the workspace the bot answers for. */
    member?: { role: string; permissions?: Record<string, boolean> };
  } = {},
) {
  const users = options.users ?? [];
  const queryBuilder: any = {
    where: vi.fn(() => queryBuilder),
    andWhere: vi.fn(() => queryBuilder),
    getOne: vi.fn(async () => users[0] ?? null),
  };
  const userRepository = {
    merge: vi.fn((entity: any, patch: any) => ({ ...entity, ...patch })),
    save: vi.fn(async (entity: any) => entity),
    createQueryBuilder: vi.fn(() => queryBuilder),
    findOne: vi.fn(async () => null),
  } as any;
  const statementsService = {
    create: vi.fn(),
    createManualExpense: vi.fn(async () => ({ id: '11111111-1111-4111-8111-111111111111' })),
    remove: vi.fn(async () => undefined),
  } as any;
  const receiptsService = {
    createFromScan: vi.fn(async () => ({
      id: '22222222-2222-4222-8222-222222222222',
      status: 'draft',
      parsedData: { amount: 42.5, currency: 'EUR', vendor: 'REWE' },
    })),
    delete: vi.fn(async () => ({ deleted: true })),
  } as any;
  const classificationService = { ensureCategory: vi.fn(async () => 'cat-none') } as any;
  const transactionRepository = { update: vi.fn(async () => ({ affected: 1 })) } as any;
  // Behaves like the unique (key, user_id, workspace_id) constraint.
  const claimedKeys = new Set<string>();
  const idempotencyKeyRepository = {
    insert: vi.fn(async (row: any) => {
      const id = `${row.key}|${row.userId}|${row.workspaceId}`;
      if (claimedKeys.has(id)) {
        throw Object.assign(new Error('duplicate key'), { code: '23505' });
      }
      claimedKeys.add(id);
      return { identifiers: [] };
    }),
  } as any;
  const workspaceMemberRepository = {
    findOne: vi.fn(async () => ({ role: 'owner', ...options.member, workspace: { currency: 'KZT' } })),
  } as any;

  const service = new TelegramService(
    { get: vi.fn().mockReturnValue('test-bot-token') } as any,
    userRepository,
    { findAndCount: vi.fn(async () => [[], 0]) } as any,
    { generateDailyReport: vi.fn(), generateMonthlyReport: vi.fn() } as any,
    statementsService,
    { findAll: vi.fn(async () => []) } as any,
    { getNetWorth: vi.fn() } as any,
    workspaceMemberRepository,
    undefined,
    receiptsService,
    classificationService,
    transactionRepository,
    idempotencyKeyRepository,
  );
  vi
    .spyOn(service as any, 'downloadTelegramFile')
    .mockResolvedValue({ originalname: 'receipt.jpg', mimetype: 'image/jpeg', path: '/tmp/r.jpg' });

  return { service, statementsService, receiptsService, transactionRepository, classificationService };
}

/** Every Telegram API call the service makes, by endpoint, with the parsed body. */
function mockFetch() {
  const calls: Array<{ url: string; body: any }> = [];
  global.fetch = vi.fn(async (url: unknown, init: any) => {
    calls.push({ url: String(url), body: JSON.parse(init.body) });
    return { ok: true, status: 200, json: async () => ({ ok: true, result: { message_id: 1 } }) };
  }) as any;
  return calls;
}

const connectedUser = {
  id: 'user-1',
  workspaceId: 'workspace-1',
  telegramId: 'tg-1',
  telegramChatId: 'chat-1',
  locale: 'en',
} as User;

describe('TelegramService inbound', () => {
  it('books a redelivered update once and replies only the first time', async () => {
    const calls = mockFetch();
    const { service, statementsService, receiptsService } = createService({
      users: [connectedUser],
    });
    const text = { update_id: 501, message: { chat: { id: 'chat-1' }, from: { id: 'tg-1' }, text: 'coffee 4.50' } };
    const photo = {
      update_id: 502,
      message: { chat: { id: 'chat-1' }, from: { id: 'tg-1' }, photo: [{ file_id: 'large' }] },
    };

    await service.handleUpdate(text);
    await service.handleUpdate(text);
    await service.handleUpdate(photo);
    await service.handleUpdate(photo);
    expect(statementsService.createManualExpense).toHaveBeenCalledTimes(1);
    expect(receiptsService.createFromScan).toHaveBeenCalledTimes(1);
    // Text: one confirmation. Photo: "reading…" and the result. Redeliveries: nothing.
    expect(calls.filter(call => call.url.endsWith('/sendMessage'))).toHaveLength(3);

    await service.handleUpdate({ ...text, update_id: 503 });
    expect(statementsService.createManualExpense).toHaveBeenCalledTimes(2);
  });

  it('turns a photo into a telegram-sourced receipt and replies with what it read', async () => {
    const calls = mockFetch();
    const { service, receiptsService } = createService({ users: [connectedUser] });

    await service.handleUpdate({
      message: {
        chat: { id: 'chat-1' },
        from: { id: 'tg-1' },
        photo: [{ file_id: 'small' }, { file_id: 'large' }],
      },
    });

    expect(receiptsService.createFromScan).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1', workspaceId: 'workspace-1', source: 'telegram' }),
    );
    expect((service as any).downloadTelegramFile).toHaveBeenCalledWith(
      'large',
      expect.any(String),
      'image/jpeg',
    );
    const messages = calls.filter(call => call.url.endsWith('/sendMessage'));
    expect(messages[messages.length - 1].body.text).toContain('REWE');
    expect(messages[messages.length - 1].body.reply_markup.inline_keyboard[0][0].callback_data).toBe(
      'rcpt:del:22222222-2222-4222-8222-222222222222',
    );
  });

  it('treats an image sent as a file like a photo, a PDF like a statement', async () => {
    mockFetch();
    const { service, receiptsService, statementsService } = createService({ users: [connectedUser] });

    await service.handleUpdate({
      message: {
        chat: { id: 'chat-1' },
        from: { id: 'tg-1' },
        document: { file_id: 'img', file_name: 'scan.png', mime_type: 'image/png' },
      },
    });
    expect(receiptsService.createFromScan).toHaveBeenCalledTimes(1);

    await service.handleUpdate({
      message: {
        chat: { id: 'chat-1' },
        from: { id: 'tg-1' },
        document: { file_id: 'pdf', file_name: 'statement.pdf', mime_type: 'application/pdf' },
      },
    });
    expect(statementsService.create).toHaveBeenCalledTimes(1);
  });

  it('books "coffee 4.50" as an unreviewed manual expense in the review inbox', async () => {
    const calls = mockFetch();
    const { service, statementsService, transactionRepository } = createService({
      users: [connectedUser],
    });

    await service.handleUpdate({
      message: { chat: { id: 'chat-1' }, from: { id: 'tg-1' }, text: 'coffee 4.50' },
    });

    expect(statementsService.createManualExpense).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: 'workspace-1',
        payload: expect.objectContaining({
          amount: '4.5',
          merchant: 'coffee',
          currency: 'KZT',
          categoryId: 'cat-none',
        }),
      }),
    );
    expect(transactionRepository.update).toHaveBeenCalledWith(
      { statementId: '11111111-1111-4111-8111-111111111111', workspaceId: 'workspace-1' },
      expect.objectContaining({ isVerified: false, categorySource: 'default' }),
    );
    const reply = calls.filter(call => call.url.endsWith('/sendMessage')).pop();
    expect(reply?.body.text).toContain('coffee');
    expect(reply?.body.reply_markup.inline_keyboard[0][0].callback_data).toBe(
      'stmt:del:11111111-1111-4111-8111-111111111111',
    );
  });

  describe('the day is the sender\'s, not the UTC one', () => {
    // 22:30 UTC on 31 January is already 1 February in Tokyo.
    const tokyo = { ...connectedUser, timeZone: 'Asia/Tokyo' } as User;
    beforeEach(() => {
      vi.useFakeTimers({ now: new Date('2026-01-31T22:30:00Z'), toFake: ['Date'] });
    });
    afterEach(() => vi.useRealTimers());
    const message = (text: string) => ({
      message: { chat: { id: 'chat-1' }, from: { id: 'tg-1' }, text },
    });

    it('dates a typed expense', async () => {
      mockFetch();
      const { service, statementsService } = createService({ users: [tokyo] });

      await service.handleUpdate(message('coffee 4.50'));

      expect(statementsService.createManualExpense).toHaveBeenCalledWith(
        expect.objectContaining({ payload: expect.objectContaining({ date: '2026-02-01' }) }),
      );
    });

    it.each([
      ['/report', { date: '2026-02-01' }],
      ['/report monthly', { year: 2026, month: 2 }],
    ])('picks the period of %s', async (command, period) => {
      mockFetch();
      const { service } = createService({ users: [tokyo] });
      const send = vi.spyOn(service, 'sendReport').mockResolvedValue({} as never);

      await service.handleUpdate(message(command));

      expect(send).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining(period),
        'workspace-1',
      );
    });
  });

  it('explains the format when the text has no amount', async () => {
    const calls = mockFetch();
    const { service, statementsService } = createService({ users: [connectedUser] });

    await service.handleUpdate({
      message: { chat: { id: 'chat-1' }, from: { id: 'tg-1' }, text: 'hello there' },
    });

    expect(statementsService.createManualExpense).not.toHaveBeenCalled();
    expect(calls[0].body.text).toContain('4.50');
  });

  it('deletes the receipt behind the button and acknowledges the tap', async () => {
    const calls = mockFetch();
    const { service, receiptsService } = createService({ users: [connectedUser] });

    await service.handleUpdate({
      callback_query: {
        id: 'cb-1',
        from: { id: 'tg-1' },
        message: { chat: { id: 'chat-1' } },
        data: 'rcpt:del:22222222-2222-4222-8222-222222222222',
      },
    });

    expect(receiptsService.delete).toHaveBeenCalledWith(
      '22222222-2222-4222-8222-222222222222',
      'workspace-1',
      'user-1',
    );
    const answer = calls.find(call => call.url.endsWith('/answerCallbackQuery'));
    expect(answer?.body.callback_query_id).toBe('cb-1');
  });

  it('says the expense went too when deleting the receipt took the one it booked', async () => {
    const calls = mockFetch();
    const { service, receiptsService } = createService({ users: [connectedUser] });
    receiptsService.delete.mockResolvedValueOnce({ success: true, expenseDeleted: true });

    await service.handleUpdate({
      callback_query: {
        id: 'cb-2',
        from: { id: 'tg-1' },
        message: { chat: { id: 'chat-1' } },
        data: 'rcpt:del:22222222-2222-4222-8222-222222222222',
      },
    });

    const reply = calls.find(call => call.url.endsWith('/sendMessage'));
    expect(reply?.body.text).toBe('Moved to the trash, and the expense it created was deleted.');
  });

  it('says a receipt was moved to the trash, not deleted, in every language of the bot', async () => {
    const calls = mockFetch();
    const { service } = createService({ users: [connectedUser] });
    await service.handleUpdate({
      callback_query: {
        id: 'cb-3',
        from: { id: 'tg-1' },
        message: { chat: { id: 'chat-1' } },
        data: 'rcpt:del:22222222-2222-4222-8222-222222222222',
      },
    });
    expect(calls.find(call => call.url.endsWith('/sendMessage'))?.body.text).toBe('Moved to the trash.');

    const { TELEGRAM_TRANSLATIONS } = await import('../../../../src/modules/telegram/telegram-translations');
    for (const [locale, messages] of Object.entries(TELEGRAM_TRANSLATIONS)) {
      expect(messages.receipt_trashed, locale).toBeTruthy();
      expect(messages.receipt_trashed_with_expense, locale).toBeTruthy();
    }
  });

  it('ignores a malformed callback without touching anything', async () => {
    const calls = mockFetch();
    const { service, receiptsService, statementsService } = createService({ users: [connectedUser] });

    await service.handleUpdate({
      callback_query: { id: 'cb-2', from: { id: 'tg-1' }, message: { chat: { id: 'chat-1' } }, data: 'stmt:del:../etc' },
    });

    expect(receiptsService.delete).not.toHaveBeenCalled();
    expect(statementsService.remove).not.toHaveBeenCalled();
    expect(calls.filter(call => call.url.endsWith('/answerCallbackQuery'))).toHaveLength(1);
  });

  describe('workspace role', () => {
    const tap = (data: string) => ({
      callback_query: { id: 'cb-9', from: { id: 'tg-1' }, message: { chat: { id: 'chat-1' } }, data },
    });
    const photo = { message: { chat: { id: 'chat-1' }, from: { id: 'tg-1' }, photo: [{ file_id: 'large' }] } };

    it('lets a viewer neither delete nor add anything', async () => {
      const calls = mockFetch();
      const { service, receiptsService, statementsService } = createService({
        users: [connectedUser],
        member: { role: 'viewer' },
      });

      await service.handleUpdate(tap('rcpt:del:22222222-2222-4222-8222-222222222222'));
      await service.handleUpdate(tap('stmt:del:11111111-1111-4111-8111-111111111111'));
      await service.handleUpdate(photo);
      await service.handleUpdate({ message: { chat: { id: 'chat-1' }, from: { id: 'tg-1' }, text: 'coffee 4.50' } });
      await service.handleUpdate({
        message: {
          chat: { id: 'chat-1' },
          from: { id: 'tg-1' },
          document: { file_id: 'pdf', file_name: 'statement.pdf', mime_type: 'application/pdf' },
        },
      });

      expect(receiptsService.delete).not.toHaveBeenCalled();
      expect(statementsService.remove).not.toHaveBeenCalled();
      expect(receiptsService.createFromScan).not.toHaveBeenCalled();
      expect(statementsService.createManualExpense).not.toHaveBeenCalled();
      expect(statementsService.create).not.toHaveBeenCalled();
      const texts = calls.filter(call => call.url.endsWith('/sendMessage')).map(call => call.body.text);
      expect(texts).toEqual([
        'Could not delete.',
        'Could not delete.',
        'Could not process the photo. Try again or upload it through the web app.',
        'Could not record the expense. Please try again.',
        'Could not process the file. Please try again later or upload it through the web app.',
      ]);
    });

    it('lets a member write only with the statements toggle', async () => {
      mockFetch();
      const without = createService({ users: [connectedUser], member: { role: 'member' } });
      await without.service.handleUpdate(tap('rcpt:del:22222222-2222-4222-8222-222222222222'));
      expect(without.receiptsService.delete).not.toHaveBeenCalled();

      const withToggle = createService({
        users: [connectedUser],
        member: { role: 'member', permissions: { canEditStatements: true } },
      });
      await withToggle.service.handleUpdate(tap('rcpt:del:22222222-2222-4222-8222-222222222222'));
      expect(withToggle.receiptsService.delete).toHaveBeenCalled();
    });

    it('still answers a viewer’s /goals', async () => {
      const calls = mockFetch();
      const { service } = createService({ users: [connectedUser], member: { role: 'viewer' } });

      await service.handleUpdate({ message: { chat: { id: 'chat-1' }, from: { id: 'tg-1' }, text: '/goals' } });

      expect(calls[0].body.text).toContain('No goals yet');
    });
  });

  describe('file transfer', () => {
    const fileService = () => {
      const { service } = createService();
      // createService stubs the download for the inbound tests; use the real one.
      (service as any).downloadTelegramFile.mockRestore();
      return service as any;
    };

    afterEach(() => vi.useRealTimers());

    it('asks Telegram for the file path again after a temporary error', async () => {
      const statuses = [502, 200];
      global.fetch = vi.fn(async () => {
        const status = statuses.shift() ?? 200;
        return new Response(JSON.stringify(status === 200 ? { ok: true, result: { file_path: 'photos/a.jpg' } } : {}), {
          status,
        });
      }) as any;

      await expect(fileService().getTelegramFilePath('file-1')).resolves.toBe('photos/a.jpg');
      expect(global.fetch).toHaveBeenCalledTimes(2);
    });

    it('gives up on a download that stalls instead of holding the update forever', async () => {
      vi.useFakeTimers();
      global.fetch = vi.fn(async (url: unknown, init: RequestInit) => {
        if (String(url).endsWith('/getFile')) {
          return new Response(JSON.stringify({ ok: true, result: { file_path: 'photos/a.jpg' } }));
        }
        return new Promise<Response>((_resolve, reject) =>
          init.signal?.addEventListener('abort', () => reject(init.signal?.reason)),
        );
      }) as any;

      const download = fileService().downloadTelegramFile('file-1', 'a.jpg', 'image/jpeg');
      const outcome = expect(download).rejects.toThrow('Telegram file download timed out');
      await vi.advanceTimersByTimeAsync(60_000);
      await outcome;
    });
  });
});
