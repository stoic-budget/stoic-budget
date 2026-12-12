import { CustomTableDataEntrySyncService } from '../../../src/modules/custom-tables/custom-table-data-entry-sync.service';
import { CustomTableFromDataEntryService } from '../../../src/modules/custom-tables/custom-table-from-data-entry.service';
import { CustomTableFromDataEntryTabService } from '../../../src/modules/custom-tables/custom-table-from-data-entry-tab.service';
import { workspaceCurrencyStub } from '../../helpers/workspace-currency-stub';

// An entry with no currency is in the workspace's; the installation default is only a last resort.
const entry = { id: 'e-1', date: '2026-01-05', amount: 10, currency: null, note: 'Lunch', type: 'cash' };

function qb(rows: unknown[]) {
  const builder: Record<string, unknown> = {};
  for (const m of ['where', 'andWhere', 'orderBy', 'addOrderBy', 'leftJoinAndSelect']) {
    builder[m] = vi.fn(() => builder);
  }
  builder.getMany = vi.fn(async () => rows);
  builder.getOne = vi.fn(async () => rows[0] ?? null);
  return builder;
}

const support = {
  ensureCanEditCustomTables: vi.fn(),
  logEvent: vi.fn(),
  logRowBatchCreate: vi.fn(),
  recalcAfterWrite: vi.fn(),
};

/** Saves echo what they get, with an id; columns get a key of their title so rows can be found. */
function repo(rows: unknown[] = []) {
  let n = 0;
  const save = async (value: unknown) =>
    Array.isArray(value)
      ? value.map(v => ({ ...v, id: `id-${++n}` }))
      : { ...(value as object), id: `id-${++n}` };
  return { createQueryBuilder: vi.fn(() => qb(rows)), create: vi.fn((v: object) => v), save };
}

const currencyOfRows = (rowRepository: ReturnType<typeof repo>) => {
  const created = rowRepository.create.mock.calls.map(([row]) => row as { data: Record<string, unknown> });
  return created.map(row => Object.values(row.data).find(value => typeof value === 'string' && value.length === 3));
};

describe('a data-entry entry with no currency, taken into a custom table', () => {
  let before: string | undefined;
  beforeEach(() => {
    before = process.env.DEFAULT_CURRENCY;
    process.env.DEFAULT_CURRENCY = 'JPY';
  });
  afterEach(() => {
    if (before === undefined) delete process.env.DEFAULT_CURRENCY;
    else process.env.DEFAULT_CURRENCY = before;
  });

  it('is in the workspace currency when the table is created from data entry', async () => {
    const rows = repo();
    const service = new CustomTableFromDataEntryService(
      repo() as never,
      repo() as never,
      rows as never,
      repo([entry]) as never,
      support as never,
      workspaceCurrencyStub('KZT') as never,
    );
    await service.createFromDataEntry('u-1', 'ws-1', { scope: 'all' } as never);
    expect(currencyOfRows(rows)).toEqual(['KZT']);
  });

  it('is in the workspace currency when the table is created from a custom tab', async () => {
    const rows = repo();
    const tab = { id: 'tab-1', name: 'Tab' };
    const service = new CustomTableFromDataEntryTabService(
      repo() as never,
      repo() as never,
      rows as never,
      repo([entry]) as never,
      repo([tab]) as never,
      support as never,
      workspaceCurrencyStub('KZT') as never,
    );
    await service.createFromDataEntryCustomTab('u-1', 'ws-1', { customTabId: 'tab-1' } as never);
    expect(currencyOfRows(rows)).toEqual(['KZT']);
  });

  it('is in the workspace currency when the table is synced', async () => {
    const saved: Array<{ data: Record<string, unknown> }> = [];
    const column = (key: string, field: string) => ({
      key,
      position: 0,
      config: { source: { kind: 'data_entry_field', field } },
    });
    const table = {
      id: 't-1',
      dataEntryScope: 'type',
      dataEntryType: 'cash',
      columns: [
        column('d', 'date'),
        column('a', 'amount'),
        column('c', 'currency'),
        column('n', 'note'),
      ],
    };
    const tables = {
      createQueryBuilder: vi.fn(() => qb([table])),
      manager: {
        transaction: async (fn: (m: unknown) => Promise<void>) =>
          fn({
            delete: async () => undefined,
            update: async () => undefined,
            save: async (_entity: unknown, chunk: Array<{ data: Record<string, unknown> }>) => {
              saved.push(...chunk);
              return chunk;
            },
          }),
      },
    };
    const service = new CustomTableDataEntrySyncService(
      tables as never,
      repo([entry]) as never,
      support as never,
      workspaceCurrencyStub('KZT') as never,
    );
    await service.syncFromDataEntry('u-1', 'ws-1', 't-1');
    expect(saved.map(row => row.data.c)).toEqual(['KZT']);
  });
});
