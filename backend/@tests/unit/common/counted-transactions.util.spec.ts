import {
  countedSql,
  countedWhere,
  flowsSql,
  onlyCounted,
  onlyFlows,
} from '@/common/utils/counted-transactions.util';

/** A query builder that only remembers its `andWhere` clauses. */
function recorder() {
  const clauses: string[] = [];
  const query = {
    andWhere(where: string) {
      clauses.push(where);
      return query;
    },
  };
  return { query, clauses };
}

describe('counted transactions', () => {
  describe('rows left out of budgets', () => {
    it('drop out of every income and spending figure built with onlyFlows', () => {
      const { query, clauses } = recorder();

      onlyFlows(query, 't');

      expect(clauses).toContain('t.excludedFromBudgets = false');
    });

    it('drop out of data-health counts too, which still look at unconfirmed rows', () => {
      const { query, clauses } = recorder();

      onlyFlows(query, 't', { includeUnconfirmed: true });

      expect(clauses).toContain('t.excludedFromBudgets = false');
      expect(clauses).not.toContain('t.isVerified = true');
    });

    it('stay in a balance built with onlyFlows, which keeps every other rule', () => {
      const { query, clauses } = recorder();

      onlyFlows(query, 't', { includeExcluded: true });

      expect(clauses.join(' ')).not.toMatch(/excluded/i);
      expect(clauses).toContain('t.isVerified = true');
      expect(clauses.join(' ')).toMatch(/statements unread/);
      expect(clauses.join(' ')).toMatch(/cryptoWalletId IS NULL/);
    });

    it('drop out of raw flows SQL, by column name and alias', () => {
      expect(flowsSql('tx')).toContain('tx.excluded_from_budgets = false');
    });

    it('keep counting in balances and net worth (onlyCounted, countedSql, countedWhere)', () => {
      const { query, clauses } = recorder();

      onlyCounted(query, 't');

      expect(clauses.join(' ')).not.toMatch(/excluded/i);
      expect(countedSql('t')).not.toMatch(/excluded/i);
      for (const where of countedWhere({ workspaceId: 'ws-1' })) {
        expect(where).not.toHaveProperty('excludedFromBudgets');
      }
    });
  });

  describe('crypto rows the person counts', () => {
    it('count in onlyFlows only while they are no transfer leg', () => {
      const { query, clauses } = recorder();

      onlyFlows(query, 't');

      expect(clauses.join(' ')).toContain(
        '(t.countsAsFlow = true AND t.transferPairId IS NULL)',
      );
    });

    it('count in raw flows SQL by column name, under the same condition', () => {
      expect(flowsSql('tx')).toContain(
        '(tx.counts_as_flow = true AND tx.transfer_pair_id IS NULL)',
      );
    });

    it('change no balance or net worth: onlyCounted and countedSql never read the flag', () => {
      const { query, clauses } = recorder();

      onlyCounted(query, 't');

      expect(clauses.join(' ')).not.toMatch(/counts_?as_?flow/i);
      expect(countedSql('t')).not.toMatch(/counts_as_flow/);
    });
  });

  describe('pending bank rows', () => {
    it('drop out of balances and net worth built with onlyCounted', () => {
      const { query, clauses } = recorder();

      onlyCounted(query, 't');

      expect(clauses).toContain('t.isPending = false');
    });

    it('drop out of raw counted SQL and every income and spending figure in raw SQL', () => {
      expect(countedSql('tx')).toContain('tx.is_pending = false');
      expect(flowsSql('tx')).toContain('tx.is_pending = false');
    });

    it('drop out of both find() alternatives', () => {
      for (const where of countedWhere({ workspaceId: 'ws-1' })) {
        expect(where).toHaveProperty('isPending', false);
      }
    });

    it('drop out of data-health counts too: a pending row waits for the bank, not for a person', () => {
      const confirmed = recorder();
      const waiting = recorder();

      onlyFlows(confirmed.query, 't');
      onlyFlows(waiting.query, 't', { includeUnconfirmed: true });

      expect(confirmed.clauses).toContain('t.isPending = false');
      expect(waiting.clauses).toContain('t.isPending = false');
    });
  });

  describe('rows of a statement held for a check (needs_review)', () => {
    const held = "trashed.status = 'needs_review'";

    it('drop out of balances, net worth and flows, confirmed or not', () => {
      const { query, clauses } = recorder();

      onlyCounted(query, 't');

      expect(clauses.join(' ')).toContain(held);
      expect(countedSql('t')).toContain(held);
      expect(flowsSql('t')).toContain(held);
    });

    it('drop out of the find() alternative that has a statement', () => {
      const [, onStatement] = countedWhere({ workspaceId: 'ws-1' });

      expect(JSON.stringify(onStatement)).toContain('needs_review');
    });

    it('take a repayment of an expense on one out of every flow', () => {
      const { query, clauses } = recorder();

      onlyFlows(query, 't');

      expect(clauses.join(' ')).toMatch(/repaid_statement\.status NOT IN \([^)]*'needs_review'/);
    });

    it('stay in data-health counts, which look at what still waits for a person', () => {
      const { query, clauses } = recorder();

      onlyFlows(query, 't', { includeUnconfirmed: true });

      expect(clauses.join(' ')).not.toContain('needs_review');
    });
  });
});
