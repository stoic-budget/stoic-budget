import { TelegramWebhookController } from '@/modules/telegram/telegram-webhook.controller';

const update = { update_id: 7, message: { message_id: 1, chat: { id: 555 }, text: '/goals' } };

describe('TelegramWebhookController', () => {
  const telegramService = { handleUpdate: vi.fn() };
  const telegramBots = { tokenOf: vi.fn().mockReturnValue('bot-token') };
  const controller = new TelegramWebhookController(telegramService as any, telegramBots as any);

  it('passes a valid update to the service', async () => {
    telegramService.handleUpdate.mockResolvedValue(undefined);

    await expect(controller.handleUpdate(update)).resolves.toEqual({ ok: true });
    expect(telegramService.handleUpdate).toHaveBeenCalledTimes(1);
  });

  // An error answer makes Telegram send the same update again while later ones pile up.
  it('answers ok when handling the update throws, so Telegram does not redeliver it', async () => {
    telegramService.handleUpdate.mockRejectedValue(new Error('chat blocked the bot'));

    await expect(controller.handleUpdate(update)).resolves.toEqual({ ok: true });
    await expect(controller.handleBotUpdate({ botId: 'bot-1' }, update)).resolves.toEqual({
      ok: true,
    });
  });
});
