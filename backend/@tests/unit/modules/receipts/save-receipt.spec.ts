import type { Receipt } from '@/entities/receipt.entity';
import { saveReceipt } from '@/modules/receipts/helpers/scan-transaction';

const NOTE = 'scan_not_read';

async function save(parsedData: Receipt['parsedData'], detectedBy = 'receipt-scan') {
  const statements = {
    findOne: vi.fn().mockResolvedValue({
      id: 'statement-1',
      parsingDetails: {
        detectedBy,
        warnings: [NOTE],
        validation: { passed: false, warnings: [NOTE, 'no date'] },
      },
    }),
    update: vi.fn(),
  };
  const receipt = { statementId: 'statement-1', workspaceId: 'workspace-1', parsedData } as Receipt;
  const receipts = {
    save: vi.fn().mockResolvedValue(receipt),
    manager: { getRepository: () => statements },
  };
  await saveReceipt(receipts as never, receipt);
  return statements.update;
}

describe('saveReceipt', () => {
  const filled = { amount: 12, date: '2026-09-14', validationIssues: [] };

  it('drops the "could not be read" warning of the scan once the receipt is filled in', async () => {
    const update = await save(filled);

    expect(update).toHaveBeenCalledWith(
      { id: 'statement-1', workspaceId: 'workspace-1' },
      {
        parsingDetails: {
          detectedBy: 'receipt-scan',
          warnings: [],
          validation: { passed: false, warnings: ['no date'] },
        },
      },
    );
  });

  it.each([
    ['the receipt still says it was not read', { ...filled, validationIssues: [NOTE] }],
    ['the amount is missing', { date: '2026-09-14' }],
  ])('leaves the warning when %s', async (_case, parsedData) => {
    expect(await save(parsedData)).not.toHaveBeenCalled();
  });

  it('leaves a bank statement alone', async () => {
    expect(await save(filled, 'parser')).not.toHaveBeenCalled();
  });
});
