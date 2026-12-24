import { taxTools } from '@/modules/mcp/tools/tax.tools';

const names = (available: boolean) =>
  taxTools({ deadlines: { available } as never, taxPack: {} as never }).map(tool => tool.name);

describe('tax tools without a deadline source', () => {
  it('offers no deadline tool when nothing lists deadlines', () => {
    expect(names(false)).not.toContain('get_tax_deadlines');
    expect(names(false)).toContain('get_tax_year_report');
  });

  it('offers it once a source lists them', () => {
    expect(names(true)).toContain('get_tax_deadlines');
  });
});
