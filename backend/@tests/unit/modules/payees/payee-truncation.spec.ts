import { payeeKeyOf } from '@/common/utils/payee-key.util';
import { PayeeEditsService } from '@/modules/payees/payee-edits.service';
import { mergeTruncatedPayees, movePayeesInto, sameTruncatedName } from '@/modules/payees/payee-truncation';

describe('sameTruncatedName', () => {
  it.each([
    ['member one kum', 'member one kumar das'],
    ['memberonekum', 'member one kum'],
    ['memberonekumarda s', 'member one kumar das'],
    ['example tech', 'example technologies lim'],
  ])('takes "%s" and "%s" for one name cut short or respaced', (a, b) => {
    expect(sameTruncatedName(a, b)).toBe(true);
    expect(sameTruncatedName(b, a)).toBe(true);
  });

  it.each([
    ['ravi', 'ravi kumar'], // too short to be a cut-off rather than a first name
    ['acme shop', 'acme shoes'],
    ['member one', 'member two'],
    ['acme store', 'acme store berlin'], // whole words: a branch, not a cut-off
    ['example bakery', 'example bakery gmbh'],
  ])('keeps "%s" and "%s" apart', (a, b) => {
    expect(sameTruncatedName(a, b)).toBe(false);
  });
});

describe('movePayeesInto', () => {
  const WORKSPACE = 'workspace-1';
  const TARGET = '11111111-1111-4111-8111-111111111111';
  const SOURCE = '22222222-2222-4222-8222-222222222222';

  it('points the rules that ask about a merged payee at the one it joins', async () => {
    const asked = [
      { field: 'payee', operator: 'equals', value: SOURCE },
      { matchMode: 'any', conditions: [{ field: 'payee', operator: 'not_equals', value: [SOURCE] }] },
    ];
    const query = vi.fn(async (sql: string) =>
      sql.includes('SELECT id, conditions') ? [{ id: 'rule-1', conditions: asked }] : [],
    );

    await movePayeesInto({ query } as never, WORKSPACE, TARGET, [SOURCE]);

    const rewrite = query.mock.calls.find(([sql]) => sql.includes('SET conditions'));
    expect(rewrite?.[1]).toEqual([
      JSON.stringify([
        { field: 'payee', operator: 'equals', value: TARGET },
        { matchMode: 'any', conditions: [{ field: 'payee', operator: 'not_equals', value: [TARGET] }] },
      ]),
      WORKSPACE,
      'rule-1',
    ]);
  });
});

describe('splitAlias of a cut-off name', () => {
  const WORKSPACE = 'workspace-1';
  const PAYEE = '11111111-1111-4111-8111-111111111111';
  const FULL = 'MEMBER ONE KUMAR DAS';
  const CUT = 'MEMBER ONE KUM';
  const keyOf = (name: string) => payeeKeyOf({ counterpartyName: name }) as string;

  it('moves the name to a payee of its own, not back to the payee it was split from (#1901)', async () => {
    // Another payee's full name the cut-off name fits too: the split must not land there.
    const aliases = new Map([
      [keyOf(FULL), PAYEE],
      [keyOf(CUT), PAYEE],
      [keyOf('MEMBER ONE KUMARI'), 'payee-other'],
    ]);
    const rows = [{ id: 'row-1', payeeKey: keyOf(CUT), payeeId: PAYEE }];
    const query = vi.fn(async (sql: string, params: string[] = []) => {
      if (sql.startsWith('DELETE FROM payee_aliases')) {
        aliases.delete(params[2]);
        return [[{ payee_key: params[2] }], 1];
      }
      if (sql.includes('LIMIT 1')) return [{ counterpartyName: CUT }];
      if (sql.startsWith('SELECT payee_id FROM payee_aliases')) {
        const id = aliases.get(params[1]);
        return id ? [{ payee_id: id }] : [];
      }
      if (sql.includes('SELECT payee_id, payee_key')) {
        return [...aliases].map(([payee_key, payee_id]) => ({ payee_id, payee_key }));
      }
      if (sql.includes('INSERT INTO payee_aliases') && !aliases.has(params[1])) {
        aliases.set(params[1], params[2]);
        return [{ payee_id: params[2] }];
      }
      if (sql.startsWith('INSERT INTO payees')) return [{ id: 'payee-new' }];
      if (sql.includes('SET payee_id = $1')) {
        const moved = rows.filter(row => row.payeeId === params[2] && row.payeeKey === params[3]);
        for (const row of moved) row.payeeId = params[0];
        return [moved.map(({ id }) => ({ id })), moved.length];
      }
      return [];
    });
    const edits = new PayeeEditsService(
      { findOne: async () => ({ id: PAYEE, workspaceId: WORKSPACE }) } as never,
      { transaction: async (work: (m: unknown) => unknown) => work({ query }) } as never,
      { createEvent: vi.fn() } as never,
      {} as never,
    );

    await edits.splitAlias(WORKSPACE, 'user-1', PAYEE, keyOf(CUT));

    expect(aliases.get(keyOf(CUT))).toBe('payee-new');
    expect(rows[0].payeeId).toBe('payee-new');
  });
});

describe('mergeTruncatedPayees after a split', () => {
  const WORKSPACE = 'workspace-1';
  const FULL = { id: '11111111-1111-4111-8111-111111111111', name: 'MEMBER ONE KUMAR DAS' };
  const CUT = { id: '22222222-2222-4222-8222-222222222222', name: 'MEMBER ONE KUM' };
  const keyOf = (name: string) => payeeKeyOf({ counterpartyName: name }) as string;

  // Another full name the cut-off name fits too, so the two full names are both its twins.
  const OTHER = { id: '33333333-3333-4333-8333-333333333333', name: 'MEMBER ONE KUMARI' };

  const merge = async (
    splits: Array<{ payee_id: string; moved_to: string }>,
    { payees = [FULL, CUT], asked = [CUT.id] } = {},
  ) => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('FROM payees p')) {
        return payees.map(payee => ({
          ...payee,
          mode: 'auto',
          category_id: null,
          counts_as_flow: false,
          rows: 1,
        }));
      }
      if (sql.includes('FROM payee_aliases WHERE workspace_id = $1')) {
        return payees.map(({ id, name }) => ({ payee_id: id, payee_key: keyOf(name) }));
      }
      if (sql.includes('FROM audit_events')) return splits;
      return [];
    });
    const merges = await mergeTruncatedPayees({ query } as never, WORKSPACE, asked);
    return { merges, query };
  };

  it('merges a cut-off name into its full name', async () => {
    const { merges } = await merge([]);
    expect(merges).toEqual([expect.objectContaining({ targetId: FULL.id })]);
  });

  it('does not merge back a name a person split off (#1901)', async () => {
    const { merges, query } = await merge([{ payee_id: FULL.id, moved_to: CUT.id }]);
    expect(merges).toEqual([]);
    expect(query.mock.calls.some(([sql]) => sql.startsWith('UPDATE transactions'))).toBe(false);
  });

  it('leaves an ambiguous cut-off name alone while it fits two full names', async () => {
    const { merges } = await merge([], { payees: [FULL, OTHER, CUT] });
    expect(merges).toEqual([]);
  });

  it('does not merge a split-off name into another full name nobody chose (#1901)', async () => {
    const split = [{ payee_id: FULL.id, moved_to: CUT.id }];
    for (const asked of [[CUT.id], [OTHER.id], [OTHER.id, CUT.id]]) {
      const { merges, query } = await merge(split, { payees: [FULL, OTHER, CUT], asked });
      expect(merges).toEqual([]);
      expect(query.mock.calls.some(([sql]) => sql.startsWith('UPDATE transactions'))).toBe(false);
    }
  });
});
