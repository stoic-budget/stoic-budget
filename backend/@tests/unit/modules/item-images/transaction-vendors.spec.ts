import { vendorsOfTransactions } from '@/modules/item-images/transaction-vendors';

const WORKSPACE = 'workspace-1';
const CHARGED = '11111111-1111-4111-8111-111111111111';
const BY_PAYEE = '22222222-2222-4222-8222-222222222222';
const OWN_LOGO = '33333333-3333-4333-8333-333333333333';

describe('vendorsOfTransactions', () => {
  it('takes the payee’s own logo first, then the matched charge, then the payee’s subscription, in the workspace', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce([
        { transactionId: OWN_LOGO, name: 'Example Aid', logoFile: 'aid.webp', website: null },
      ])
      .mockResolvedValueOnce([{ transactionId: CHARGED, name: 'Example Stream', domain: 'example.com' }])
      .mockResolvedValueOnce([{ transactionId: BY_PAYEE, name: 'Example Cloud', domain: null }]);

    const vendors = await vendorsOfTransactions({ query } as any, WORKSPACE, [OWN_LOGO, CHARGED, BY_PAYEE]);

    expect(vendors).toEqual([
      {
        subjectId: OWN_LOGO,
        name: 'Example Aid',
        domain: null,
        logoUrl: '/uploads/payee-logos/aid.webp',
        website: null,
      },
      { subjectId: CHARGED, name: 'Example Stream', domain: 'example.com', logoUrl: null, website: null },
      { subjectId: BY_PAYEE, name: 'Example Cloud', domain: null, logoUrl: null, website: null },
    ]);
    expect(query.mock.calls[0][1]).toEqual([WORKSPACE, [OWN_LOGO, CHARGED, BY_PAYEE]]);
    // Each step asks only about the rows the ones before it did not answer.
    expect(query.mock.calls[1][1]).toEqual([WORKSPACE, [CHARGED, BY_PAYEE]]);
    expect(query.mock.calls[2][1]).toEqual([WORKSPACE, [BY_PAYEE]]);
    for (const [sql] of query.mock.calls) {
      expect(sql).toMatch(/workspace_id = \$1/);
    }
  });

  it('asks nothing for no rows', async () => {
    const query = vi.fn();

    expect(await vendorsOfTransactions({ query } as any, WORKSPACE, [])).toEqual([]);
    expect(query).not.toHaveBeenCalled();
  });
});
