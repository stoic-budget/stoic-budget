import { BadRequestException } from '@nestjs/common';
import { LoanPaymentSplitService } from '@/modules/loans/loan-payment-split.service';
import { LoanScheduleService } from '@/modules/loans/loan-schedule.service';
import { StatementRowsService } from '@/modules/statements/statement-rows.service';
import { saveWalletChange } from '@/modules/wallets/wallet-change';

vi.mock('@/modules/statements/statement-access', () => ({
  ensureCanEditStatements: vi.fn(),
  ensureCanModifyStatement: vi.fn(),
}));

/** Each amount is judged against the currency of the account, bill or row it lands in (#1216). */
const reached = new Error('reached the write');

describe('wallet-change: credit limit', () => {
  const change = (currency: string, creditLimit: number) => {
    const wallet = { id: 'w1', type: 'credit_card', currency };
    const manager = {
      getRepository: () => ({
        findOne: vi.fn().mockResolvedValue(wallet),
        update: vi.fn().mockRejectedValue(reached),
      }),
    };
    const repository = { manager: { transaction: (run: (m: unknown) => unknown) => run(manager) } };
    return saveWalletChange(repository as never, 'w1', 'ws-1', { creditLimit } as never, 'Wallet');
  };

  it('refuses 12.345 on USD and lets it through on KWD', async () => {
    await expect(change('USD', 12.345)).rejects.toBeInstanceOf(BadRequestException);
    await expect(change('KWD', 12.345)).rejects.toBe(reached);
  });

  it('keeps JPY as it was: two decimals', async () => {
    await expect(change('JPY', 1500.5)).rejects.toBe(reached);
  });
});

describe('statement-rows: a row added by hand', () => {
  const add = (currency: string, amount: number) => {
    const statements = {};
    const transactions = {
      findOne: vi.fn().mockResolvedValue({ currency }),
      create: vi.fn(row => row),
      save: vi.fn().mockRejectedValue(reached),
    };
    const statementsService = {
      findOne: vi.fn().mockResolvedValue({ id: 's1', userId: 'u1', workspaceId: 'ws-1', currency }),
    };
    const service = new StatementRowsService(
      statements as never,
      transactions as never,
      {} as never,
      statementsService as never,
    );
    return service.addRow('s1', 'u1', 'ws-1', {
      transactionDate: '2026-12-01',
      counterpartyName: 'ACME Store',
      amount,
    } as never);
  };

  it('refuses 12.345 on USD and lets it through on KWD', async () => {
    await expect(add('USD', -12.345)).rejects.toBeInstanceOf(BadRequestException);
    await expect(add('KWD', -12.345)).rejects.toBe(reached);
  });

  it('keeps JPY as it was: two decimals', async () => {
    await expect(add('JPY', -1500.5)).rejects.toBe(reached);
  });
});

describe('loan payment split: the interest', () => {
  const split = (currency: string, interest: number) => {
    const loanTerms = { planOf: vi.fn().mockResolvedValue({ wallet: { currency }, input: {} }) };
    const transactions = { manager: { transaction: vi.fn().mockRejectedValue(reached) } };
    const service = new LoanPaymentSplitService(
      loanTerms as never,
      {} as never,
      transactions as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    return service.split('w1', 't1', 'ws-1', 'u1', null, interest);
  };

  it('refuses 12.345 on USD and lets it through on KWD', async () => {
    await expect(split('USD', 12.345)).rejects.toBeInstanceOf(BadRequestException);
    await expect(split('KWD', 12.345)).rejects.toBe(reached);
  });
});

describe('loan schedule what-if: extra payments', () => {
  const whatIf = (currency: string, amount: number) => {
    const input = {
      principal: 1000,
      startDate: '2026-01-15',
      termMonths: 12,
      paymentDay: 15,
      method: 'annuity',
      dayCount: '30/360',
      annualRate: 5,
      rateChanges: [],
      extraPayments: [],
      recurringExtras: [],
      extraMode: 'reduce_term',
      currency,
    };
    const loanTerms = { planOf: vi.fn().mockResolvedValue({ wallet: { currency }, input }) };
    const service = new LoanScheduleService(loanTerms as never, {} as never, {} as never);
    return service.whatIf('w1', 'ws-1', {
      mode: 'reduce_term',
      extraPayments: [{ date: '2026-06-15', amount }],
    } as never);
  };

  it('refuses 12.345 on USD and lets it through on KWD', async () => {
    await expect(whatIf('USD', 12.345)).rejects.toBeInstanceOf(BadRequestException);
    await expect(whatIf('KWD', 12.345)).resolves.toBeDefined();
  });
});
