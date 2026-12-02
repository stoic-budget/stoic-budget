import type { User } from '@/entities/user.entity';
import { StatementRowsController } from '@/modules/statements/statement-rows.controller';
import type { StatementRowsService } from '@/modules/statements/statement-rows.service';
import type { StatementsService } from '@/modules/statements/statements.service';

describe('StatementRowsController reprocess (#1139)', () => {
  const user = { id: 'user-1' } as User;
  const build = () => {
    const reprocess = vi.fn().mockResolvedValue({ id: 's1', status: 'uploaded' });
    const answerDecimalMark = vi.fn().mockResolvedValue(null);
    const controller = new StatementRowsController(
      { answerDecimalMark } as unknown as StatementRowsService,
      { reprocess } as unknown as StatementsService,
    );
    return { controller, reprocess, answerDecimalMark };
  };

  it('re-reads every row when a decimal mark is chosen, whatever the mode', async () => {
    const { controller, reprocess } = build();
    await controller.reprocess({ id: 's1' }, user, 'ws-1', { mode: 'merge', decimalMark: ',' });
    expect(reprocess).toHaveBeenLastCalledWith('s1', 'user-1', 'ws-1', 'replace', ',');
    await controller.reprocess({ id: 's1' }, user, 'ws-1', {});
    expect(reprocess).toHaveBeenLastCalledWith('s1', 'user-1', 'ws-1', 'merge', undefined);
  });

  it('records the mark the rows were read with, and reads nothing again', async () => {
    const { controller, reprocess, answerDecimalMark } = build();
    answerDecimalMark.mockResolvedValueOnce({ id: 's1', status: 'completed' });
    expect(await controller.reprocess({ id: 's1' }, user, 'ws-1', { decimalMark: '.' })).toEqual({
      id: 's1',
      status: 'completed',
    });
    expect(answerDecimalMark).toHaveBeenCalledWith('s1', 'user-1', 'ws-1', '.');
    expect(reprocess).not.toHaveBeenCalled();
  });

  it('asks the rows service nothing when no mark is sent', async () => {
    const { controller, answerDecimalMark } = build();
    await controller.reprocess({ id: 's1' }, user, 'ws-1', { mode: 'replace' });
    expect(answerDecimalMark).not.toHaveBeenCalled();
  });
});
