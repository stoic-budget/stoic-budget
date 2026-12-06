import { describe, expect, it } from 'vitest';
import type { CryptoDisposal } from '../hooks/useCrypto';
import { gainsCsv } from './gains-csv';

const disposal = (amount: number) =>
  ({
    asset: 'ACME',
    date: '2026-01-05',
    acquiredOn: null,
    amount,
    proceeds: 12.5,
    cost: 0.1,
    gain: 12.4,
    heldDays: null,
    uncoveredAmount: 1e-8,
    uncoveredProceeds: 0,
    proceedsUnknown: false,
  }) as unknown as CryptoDisposal;

describe('dust in the gains CSV', () => {
  it('is written as a plain decimal', () => {
    expect(gainsCsv([disposal(1e-7)]).split('\n')[1]).toBe(
      'ACME,2026-01-05,,0.0000001,12.5,0.1,12.4,,0.00000001,0',
    );
  });

  it('leaves other figures as they were', () => {
    expect(gainsCsv([disposal(1234.5678)]).split('\n')[1]).toContain(',1234.5678,');
  });
});
