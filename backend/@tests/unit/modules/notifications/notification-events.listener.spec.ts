import { NotificationType } from '../../../../src/entities/notification.entity';
import { NotificationEventsListener } from '../../../../src/modules/notifications/notification-events.listener';
import { renderNotification } from '../../../../src/modules/notifications/notification-translations';

describe('NotificationEventsListener — tax deadlines', () => {
  const notificationsService = {
    removeForWorkspace: vi.fn(async () => 1),
    createForWorkspaceMembers: vi.fn(async () => 1),
  };
  const listener = new NotificationEventsListener(notificationsService as never);
  const types = [NotificationType.TAX_DEADLINE_UPCOMING, NotificationType.TAX_DEADLINE_OVERDUE];
  const q3 = {
    workspaceId: 'ws-1',
    kind: 'vat_return' as const,
    periodStart: '2026-07-01',
    periodEnd: '2026-09-30',
    dueDate: '2026-10-12',
    returnName: 'Umsatzsteuer-Voranmeldung',
  };

  beforeEach(() => vi.clearAllMocks());

  it('removes the due-soon reminder for the period before the overdue one goes out', async () => {
    await listener.onTaxDeadlineUpcoming({ ...q3, daysLeft: -1 });

    expect(notificationsService.removeForWorkspace).toHaveBeenCalledWith('ws-1', types, {
      kind: 'vat_return',
      dueDate: '2026-10-12',
    });
    expect(notificationsService.removeForWorkspace.mock.invocationCallOrder[0]).toBeLessThan(
      notificationsService.createForWorkspaceMembers.mock.invocationCallOrder[0],
    );
    expect(notificationsService.createForWorkspaceMembers).toHaveBeenCalledWith(
      expect.objectContaining({
        type: NotificationType.TAX_DEADLINE_OVERDUE,
        messageKey: 'tax.deadline.vat.overdue',
        meta: expect.objectContaining({ kind: 'vat_return', periodEnd: '2026-09-30' }),
      }),
    );
  });

  it('removes both reminders for a period once its return is filed', async () => {
    await listener.onTaxDeadlineResolved({
      workspaceId: 'ws-1',
      kind: 'vat_return',
      periodEnd: '2026-09-30',
    });

    expect(notificationsService.removeForWorkspace).toHaveBeenCalledWith('ws-1', types, {
      kind: 'vat_return',
      periodEnd: '2026-09-30',
    });
    expect(notificationsService.createForWorkspaceMembers).not.toHaveBeenCalled();
  });
});

describe('NotificationEventsListener — a statement that could not be read', () => {
  const notificationsService = { create: vi.fn(async () => undefined) };
  const listener = new NotificationEventsListener(notificationsService as never);
  const failure = {
    workspaceId: 'ws-1',
    userId: 'user-1',
    statementId: 'statement-1',
    statementName: 'statement.pdf',
    errorMessage: 'This PDF is locked with a password',
  };
  const sent = () => {
    const [[notification]] = notificationsService.create.mock.calls as unknown as [
      [{ messageKey: string; messageParams: Record<string, string> }],
    ];
    return renderNotification('en', notification.messageKey as never, notification.messageParams);
  };

  beforeEach(() => vi.clearAllMocks());

  it('says a locked PDF is locked and what to do, not "failed to process"', async () => {
    await listener.onParsingError({ ...failure, passwordRequired: true });

    expect(sent()).toEqual({
      title: 'Statement locked with a password',
      message: '"statement.pdf" is locked with a password. Upload a copy without the password',
    });
  });

  it('says a damaged PDF is damaged and what to do, not "failed to process"', async () => {
    await listener.onParsingError({
      ...failure,
      errorMessage: "This PDF is damaged and can't be read",
      fileDamaged: true,
    });

    expect(sent()).toEqual({
      title: 'Statement file is damaged',
      message: '"statement.pdf" is damaged and can\'t be read. Download it again from your bank',
    });
  });

  it('says a whole PDF nothing here opens can\'t be read here, and how to get one that reads', async () => {
    await listener.onParsingError({
      ...failure,
      errorMessage: "This PDF can't be read here",
      fileUnreadable: true,
    });

    expect(sent()).toEqual({
      title: "Statement file can't be read here",
      message:
        '"statement.pdf" can\'t be read here. Open it in another PDF viewer, such as Firefox, print it to a new PDF and upload that',
    });
  });

  it('keeps the parsing error for any other failure', async () => {
    await listener.onParsingError({ ...failure, errorMessage: 'No parser found' });

    expect(sent().title).toBe('Statement parsing error');
  });
});
