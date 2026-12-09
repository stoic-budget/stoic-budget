import { InvoicesService } from '@/modules/invoices/invoices.service';
import { Invoice } from '@/entities/invoice.entity';
import { InvoiceLineItem } from '@/entities/invoice-line-item.entity';
import { TaxRate } from '@/entities/tax-rate.entity';

/** The real pricing runs; only the database is an in-memory stand-in. */
function serviceWithMemoryDb() {
  const invoices: Array<Record<string, unknown>> = [];
  const lines: Array<Record<string, unknown>> = [];
  const repoFor = (entity: unknown) => {
    if (entity === Invoice) {
      return {
        create: (value: object) => ({ ...value }),
        save: async (value: Record<string, unknown>) => {
          if (!value.id) {
            value.id = 'inv-1';
            invoices.push(value);
          }
          return value;
        },
        findOneOrFail: async () => invoices[0],
      };
    }
    if (entity === InvoiceLineItem) {
      return {
        delete: async () => undefined,
        insert: async (rows: Array<Record<string, unknown>>) => lines.push(...rows),
        find: async () => lines,
      };
    }
    if (entity === TaxRate) {
      return { findBy: async () => [] };
    }
    throw new Error('unexpected repository');
  };
  const manager = { getRepository: repoFor, transaction: async (run: (m: unknown) => unknown) => run(manager) };
  const service = new InvoicesService({ manager } as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never);
  return { service, invoices };
}

const template = (currency: string, pricingVersion: number) =>
  ({
    id: 'tpl-1',
    workspaceId: 'ws-1',
    clientId: 'cl-1',
    currency,
    pricingVersion,
    pricesIncludeTax: false,
    notes: null,
    buyerReference: null,
    issueDate: '2026-01-01',
    dueDate: '2026-01-15',
    nextIssueDate: '2026-02-01',
  }) as never;
const item = (quantity: number, unitPrice: number) =>
  ({ description: 'ACME retainer', quantity, unitPrice, taxRateId: null, categoryId: null, unitCode: 'C62', adjustmentPercent: null }) as never;

describe('InvoicesService.cloneAsDraft prices the copy like its template', () => {
  it('keeps a legacy yen template in cents: 3 x 333.33 stays 999.99, not 1000', async () => {
    const { service } = serviceWithMemoryDb();

    const copy = await service.cloneAsDraft(template('JPY', 2), [item(3, 333.33)]);

    expect(copy.pricingVersion).toBe(2);
    expect(copy.total).toBe(999.99);
  });

  it('prices a new yen template (version 3) in whole yen', async () => {
    const { service } = serviceWithMemoryDb();

    const copy = await service.cloneAsDraft(template('JPY', 3), [item(3, 333)]);

    expect(copy.pricingVersion).toBe(3);
    expect(copy.total).toBe(999);
  });

  it('a euro template keeps its version and its cents', async () => {
    const { service } = serviceWithMemoryDb();

    const copy = await service.cloneAsDraft(template('EUR', 1), [item(3, 33.33)]);

    expect(copy.pricingVersion).toBe(1);
    expect(copy.total).toBe(99.99);
  });
});
