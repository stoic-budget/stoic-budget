import { describe, expect, it } from 'vitest';
import {
  resolveDashboardEffectivePeriod,
} from './dashboard-effective-window';

describe('dashboard effective window helpers', () => {
  it('formats effective period only when both bounds are present', () => {
    expect(resolveDashboardEffectivePeriod('2025-05-01', '2025-05-31')).toBe(
      '2025-05-01 - 2025-05-31',
    );
    expect(resolveDashboardEffectivePeriod('2025-05-01', null)).toBeNull();
  });
});
