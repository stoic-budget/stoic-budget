import type { DayConvert } from '../../../../src/modules/exchange-rates/day-converter';
import { markIncompleteNodes } from '../../../../src/modules/reports/spend-flow-incomplete';
import type { SpendFlow } from '../../../../src/modules/reports/spend-flow.types';

/** A converter that has a rate for EUR only, and names ZZQ as missing. */
const convert = Object.assign(
  (amount: string | number | null | undefined, currency: string | null | undefined) =>
    currency === 'ZZQ' ? 0 : Number(amount),
  { missing: ['ZZQ'], missingFrom: [{ currency: 'ZZQ', firstDay: '2026-11-03' }] },
) as unknown as DayConvert;

const node = (id: string, kind: SpendFlow['nodes'][number]['kind']) => ({
  id,
  kind,
  name: id,
  amount: 10,
  share: 0.5,
  color: null,
});

const flow: SpendFlow = {
  total: 20,
  nodes: [
    node('total', 'total'),
    node('cat:root-a', 'category'),
    node('m:root-a:acme-market', 'merchant'),
    node('cat:root-b', 'category'),
  ],
  links: [],
};

describe('markIncompleteNodes', () => {
  it('marks the root category and the merchant that hold a row with no rate, and nothing else', () => {
    const rows = [
      { categoryId: 'child-a', merchantKey: 'acme-market', total: '40', currency: 'ZZQ', day: '2026-11-03' },
      { categoryId: 'root-b', merchantKey: 'acme-cafe', total: '5', currency: 'EUR', day: '2026-11-03' },
    ];
    const categories = [
      { id: 'root-a', parentId: null },
      { id: 'child-a', parentId: 'root-a' },
      { id: 'root-b', parentId: null },
    ];

    const marked = markIncompleteNodes(flow, rows, convert, 'EUR', categories);

    expect(marked.nodes.filter(entry => entry.incomplete).map(entry => entry.id)).toEqual([
      'cat:root-a',
      'm:root-a:acme-market',
    ]);
  });

  it('leaves the flow as it is when every row has a rate', () => {
    const rows = [{ categoryId: 'root-b', merchantKey: null, total: '5', currency: 'EUR', day: '2026-11-03' }];

    expect(markIncompleteNodes(flow, rows, convert, 'EUR', [{ id: 'root-b', parentId: null }])).toBe(flow);
  });
});
