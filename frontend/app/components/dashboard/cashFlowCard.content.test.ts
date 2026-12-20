import { describe, expect, it } from 'vitest';
import content from './cashFlowCard.content';

describe('cashFlowCard content', () => {
  it('names the within-limit spending "Within budget", never the budget total', () => {
    const { translation } = content.content.budgeted as unknown as {
      translation: Record<string, string>;
    };
    expect(translation.en).toBe('Within budget');
    // The participle ("budgeted") reads as the planned total, which the figure is not.
    for (const participle of ['Budgeted', 'Budgetiert', 'Budgété', 'Presupuestado', 'Orçado',
      'Bütçelenen', 'Gebudgetteerd', 'Budgeterat', 'Budgetteret', 'Budsjettert', 'Budjetoitu',
      'Dianggarkan']) {
      expect(Object.values(translation)).not.toContain(participle);
    }
  });
});
