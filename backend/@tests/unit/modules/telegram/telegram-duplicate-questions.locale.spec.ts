import { TelegramDuplicateQuestionsService } from '@/modules/telegram/telegram-duplicate-questions.service';
import { renderTelegramMessage } from '@/modules/telegram/telegram-translations';

/** The questions speak the language picked in the app for the statement's workspace (#1780). */
describe('TelegramDuplicateQuestionsService language', () => {
  const row = {
    id: 'tx-2',
    duplicateOfId: 'tx-1',
    duplicateConfidence: '0.8',
    amount: '-20.00',
    currency: 'EUR',
    transactionDate: '2026-03-11',
    counterpartyName: 'ACME Store - Wireless Buds',
  };
  const original = { ...row, id: 'tx-1', duplicateOfId: null, transactionDate: '2026-03-10' };

  it("asks in the workspace's language, not the account's", async () => {
    // Every builder call returns the builder; the query answers one doubtful row.
    const query: any = new Proxy(
      {},
      { get: (_, key) => (key === 'getManyAndCount' ? async () => [[row], 1] : () => query) },
    );
    const transactions = { createQueryBuilder: () => query, findBy: vi.fn(async () => [original]) };
    const users = {
      findOneBy: vi.fn(async () => ({
        id: 'user-1',
        locale: 'en',
        telegramChatId: 'chat-1',
        telegramWorkspaceId: 'ws-1',
      })),
    };
    const members = {
      findOneBy: vi.fn(async () => ({ id: 'm-1', role: 'owner', permissions: null, locale: 'de' })),
    };
    const telegram = { sendMessage: vi.fn(async () => ({})) };
    const service = new TelegramDuplicateQuestionsService(
      transactions as never,
      users as never,
      members as never,
      { findOneBy: vi.fn(async () => null) } as never,
      telegram as never,
      { get: () => '' } as never,
    );

    expect(await service.ask('ws-1', 'statement-1', 'user-1')).toBe(1);

    expect(members.findOneBy).toHaveBeenCalledWith({ workspaceId: 'ws-1', userId: 'user-1' });
    const [, , , keyboard] = telegram.sendMessage.mock.calls[0] as unknown as [
      string,
      string,
      unknown,
      { inline_keyboard: Array<Array<{ text: string }>> },
    ];
    expect(keyboard.inline_keyboard[0][0].text).toBe(renderTelegramMessage('de', 'dup_yes_button'));
    expect(renderTelegramMessage('de', 'dup_yes_button')).not.toBe(
      renderTelegramMessage('en', 'dup_yes_button'),
    );
  });
});
