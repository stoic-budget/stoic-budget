import {
  findMultiChargeMatch,
  looksLikeSeller,
  type MatchCandidate,
  matchPrepaidReceipt,
  matchReceiptToTransactions,
  type ReceiptMatchInput,
  scoreCandidates,
} from '../../../../src/modules/receipts/services/receipt-transaction-match';

const row = (overrides: Partial<MatchCandidate> & { id: string }): MatchCandidate => ({
  transactionDate: '2026-05-10',
  amount: 42.5,
  currency: 'EUR',
  counterpartyName: 'REWE SAGT DANKE',
  vendorNormalized: null,
  transactionType: 'expense',
  ...overrides,
});

const receipt: ReceiptMatchInput = {
  amount: 42.5,
  currency: 'EUR',
  date: '2026-05-10',
  vendor: 'REWE',
  transactionType: 'expense',
};

describe('receipt → transaction matcher', () => {
  it('matches the row with the same money, same day and the same name', () => {
    const match = matchReceiptToTransactions(receipt, [
      row({ id: 'rewe' }),
      row({ id: 'other', counterpartyName: 'LIDL', transactionDate: '2026-05-12' }),
    ]);
    expect(match).toEqual({ transactionIds: ['rewe'], kind: 'single', score: expect.any(Number) });
  });

  it('refuses when two rows are equally plausible', () => {
    expect(
      matchReceiptToTransactions(receipt, [
        row({ id: 'a', counterpartyName: 'REWE' }),
        row({ id: 'b', counterpartyName: 'REWE' }),
      ]),
    ).toBeNull();
  });

  it('ignores other currencies, the other direction, far dates and other amounts', () => {
    expect(
      scoreCandidates(receipt, [
        row({ id: 'usd', currency: 'USD' }),
        row({ id: 'income', transactionType: 'income' }),
        row({ id: 'late', transactionDate: '2026-05-20' }),
        row({ id: 'cheap', amount: 40 }),
      ]),
    ).toEqual([]);
  });

  it('tolerates a cent of rounding and a day of settlement delay', () => {
    const [best] = scoreCandidates(receipt, [
      row({ id: 'close', amount: 42.9, transactionDate: '2026-05-11' }),
    ]);
    expect(best?.candidate.id).toBe('close');
    expect(best?.score).toBeGreaterThanOrEqual(0.6);
  });

  it('does not match without a date', () => {
    expect(matchReceiptToTransactions({ ...receipt, date: null }, [row({ id: 'rewe' })])).toBeNull();
  });

  it('finds the shipments that add up to one Amazon order', () => {
    const order: ReceiptMatchInput = {
      amount: 99.97,
      currency: 'EUR',
      date: '2026-05-10',
      vendor: 'Amazon.de',
      transactionType: 'expense',
    };
    const match = findMultiChargeMatch(order, [
      row({ id: 's1', counterpartyName: 'AMAZON.DE', amount: 50, transactionDate: '2026-05-11' }),
      row({ id: 's2', counterpartyName: 'AMAZON.DE', amount: 37, transactionDate: '2026-05-12' }),
      row({ id: 's3', counterpartyName: 'AMAZON.DE', amount: 12.97, transactionDate: '2026-05-14' }),
      row({ id: 'noise', counterpartyName: 'AMAZON.DE', amount: 12.97, transactionDate: '2026-05-30' }),
      row({ id: 'lidl', counterpartyName: 'LIDL', amount: 50, transactionDate: '2026-05-11' }),
    ]);
    expect(match).toEqual({ transactionIds: ['s1', 's2', 's3'], kind: 'multi', score: 0.7 });
  });

  it('prefers a single match over a multi-charge set', () => {
    const match = matchReceiptToTransactions(receipt, [
      row({ id: 'whole' }),
      row({ id: 'half-a', amount: 20 }),
      row({ id: 'half-b', amount: 22.5 }),
    ]);
    expect(match?.transactionIds).toEqual(['whole']);
  });

  describe('a fully prepaid e-invoice', () => {
    it('finds the charge weeks before the invoice, the closest first', () => {
      const match = matchPrepaidReceipt(receipt, [
        row({ id: 'order-day', transactionDate: '2026-05-05' }),
        row({ id: 'older', transactionDate: '2026-04-20' }),
      ]);
      expect(match?.transactionIds).toEqual(['order-day']);
    });

    it('looks further back than a few days only for a row of the same payee', () => {
      expect(
        matchPrepaidReceipt(receipt, [
          row({ id: 'elsewhere', transactionDate: '2026-05-01', counterpartyName: 'Example Streaming' }),
        ]),
      ).toBeNull();
    });

    it('does not look more than a few days after the invoice', () => {
      expect(
        matchPrepaidReceipt(receipt, [row({ id: 'later', transactionDate: '2026-05-15' })]),
      ).toBeNull();
    });
  });

  describe('looksLikeSeller', () => {
    const bank = (counterpartyName: string) => ({ counterpartyName, vendorNormalized: null });

    it('knows the seller in the names banks and PayPal cut short', () => {
      expect(looksLikeSeller('ACME Software GmbH', bank('PAYPAL *ACMESOFTW'))).toBe(true);
      expect(looksLikeSeller('ACME Software GmbH', bank('ACME SW 1234 MUNICH'))).toBe(true);
    });

    it.each([
      ['ACME Software GmbH', 'Globex Software Ltd'],
      ['Northwind Services GmbH', 'Contoso Services'],
      ['Northwind Services GmbH', 'SEPA DD CITY SERVICES'],
      ['Example Online GmbH', 'ONLINE SHOP FABRIKAM'],
      ['Example Online GmbH', 'Exampleville Bakery'],
      ['Deutsche Example AG', 'Deutsche Bahn'],
      ['Digital Media Solutions GmbH', 'Fabrikam Digital'],
      ['Fabrikam Store Ltd', 'APPLE STORE'],
      ['Contoso Group plc', 'NETFLIX GROUP'],
      ['Tailspin Europe B.V.', 'RYANAIR EUROPE'],
      ['Nord Example GmbH', 'NORDSEE RESTAURANT'],
      ['Post Example AG', 'DEUTSCHE POST'],
      ['ACME Software GmbH', 'Other Shop'],
    ])('does not take %s for %s: a generic word or a cut in common is another company', (seller, text) => {
      expect(looksLikeSeller(seller, bank(text))).toBe(false);
    });

    it('takes a bank text with the same first distinctive word, even of another branch', () => {
      // Amazon Web Services and the marketplace share "AMAZON": the name cannot tell them apart.
      expect(looksLikeSeller('Amazon Web Services EMEA SARL', bank('AMAZON MKTPLACE DE'))).toBe(true);
    });

    it('needs a seller name with a distinctive word', () => {
      expect(looksLikeSeller(null, bank('PAYPAL *ACMESOFTW'))).toBe(false);
      expect(looksLikeSeller('Digital Services GmbH', bank('DIGITAL SERVICES'))).toBe(false);
    });

    it('lets the prepaid look-back find a PayPal charge, and not another company of the price', () => {
      const seller = { ...receipt, vendor: 'ACME Software GmbH' };
      const paypal = row({ id: 'paypal', transactionDate: '2026-05-01', counterpartyName: 'PAYPAL *ACMESOFTW' });
      const globex = row({ id: 'globex', transactionDate: '2026-04-30', counterpartyName: 'Globex Software Ltd' });
      expect(matchPrepaidReceipt(seller, [globex])).toBeNull();
      expect(matchPrepaidReceipt(seller, [paypal, globex])?.transactionIds).toEqual(['paypal']);
    });

    it("prefers the seller's charge to another payee's of the price near the invoice date", () => {
      const seller = { ...receipt, vendor: 'ACME Software GmbH' };
      const other = row({ id: 'other', transactionDate: '2026-05-09', counterpartyName: 'Other Shop' });
      const paypal = row({ id: 'paypal', transactionDate: '2026-05-05', counterpartyName: 'PAYPAL *ACMESOFTW' });
      expect(matchPrepaidReceipt(seller, [other, paypal])?.transactionIds).toEqual(['paypal']);
    });
  });
});
