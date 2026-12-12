import { PayablesService } from '@/modules/payables/payables.service';
import { workspaceCurrencyStub } from '../../../helpers/workspace-currency-stub';

describe('PayablesService.suggestAllocation', () => {
  it('reads a transaction with no currency as the workspace currency, not the installation default', async () => {
    const before = process.env.DEFAULT_CURRENCY;
    process.env.DEFAULT_CURRENCY = 'JPY';
    try {
      const service = Object.assign(Object.create(PayablesService.prototype), {
        transactionRepository: {
          findOne: async () => ({ id: 'tx-1', currency: '', amount: 0, debit: 0, credit: 0 }),
        },
        paymentRepository: {
          createQueryBuilder: () => {
            const query: Record<string, unknown> = {};
            for (const method of ['select', 'where', 'andWhere']) query[method] = () => query;
            query.getRawOne = async () => ({ sum: '0' });
            return query;
          },
        },
        workspaceCurrency: workspaceCurrencyStub('KZT'),
      }) as PayablesService;

      const suggestion = await service.suggestAllocation('ws-1', 'tx-1');

      expect(suggestion.currency).toBe('KZT');
    } finally {
      if (before === undefined) delete process.env.DEFAULT_CURRENCY;
      else process.env.DEFAULT_CURRENCY = before;
    }
  });
});
