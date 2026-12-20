import { describe, expect, it } from 'vitest';
import type { ReceiptDocument, StatementMeta, Transaction } from '../types/statement-types';
import { keepConfirmed } from './confirmed-analytics';

const transaction = (id: string, isVerified?: boolean): Transaction => ({ id, isVerified });
const receipt = (id: string, status: string): ReceiptDocument =>
  (({
    id,
    status,
    subject: id,
    sender: 's',
    receivedAt: '2026-09-01'
  }) as ReceiptDocument);

describe('keepConfirmed', () => {
  it('keeps only confirmed transactions and approved receipts', () => {
    const result = keepConfirmed({
      transactions: [transaction('ok', true), transaction('open', false), transaction('old')],
      receipts: [receipt('approved', 'approved'), receipt('draft', 'draft'), receipt('nr', 'needs_review')],
    });

    expect(result.transactions.map(item => item.id)).toEqual(['ok']);
    expect(result.receipts.map(item => item.id)).toEqual(['approved']);
  });

  it('leaves out a row the bank still holds, even an approved one', () => {
    const result = keepConfirmed({
      transactions: [{ id: 'held', isVerified: true, isPending: true }, transaction('booked', true)],
      receipts: [],
    });

    expect(result.transactions.map(item => item.id)).toEqual(['booked']);
  });

  it('keeps a receipt out with a row nobody confirmed or the bank still holds', () => {
    const linked = (id: string, transactionId: string): ReceiptDocument =>
      ({ ...receipt(id, 'approved'), transactionId }) as ReceiptDocument;
    const result = keepConfirmed({
      transactions: [transaction('open', false), { id: 'held', isVerified: true, isPending: true }],
      receipts: [linked('r1', 'open'), linked('r2', 'held')],
    });

    expect(result.receipts).toEqual([]);
  });

  it('leaves out what is no income or spending, as the tiles beside the tables do', () => {
    const result = keepConfirmed({
      transactions: [
        transaction('purchase', true),
        { id: 'to-savings', isVerified: true, transferPairId: 'pair-1' },
        { id: 'from-main', isVerified: true, transferPairId: 'pair-1' },
        { id: 'car', isVerified: true, excludedFromBudgets: true },
        { id: 'swap', isVerified: true, cryptoWalletId: 'wallet-1' },
      ],
      receipts: [],
    });

    expect(result.transactions.map(item => item.id)).toEqual(['purchase']);
  });

  it('counts a crypto payment the person counts as spending, as the dashboard does', () => {
    const result = keepConfirmed({
      transactions: [
        { id: 'swap', isVerified: true, cryptoWalletId: 'wallet-1' },
        { id: 'dinner', isVerified: true, cryptoWalletId: 'wallet-1', countsAsFlow: true },
        {
          id: 'moved',
          isVerified: true,
          cryptoWalletId: 'wallet-1',
          countsAsFlow: true,
          transferPairId: 'pair-2',
        },
      ],
      receipts: [],
    });

    expect(result.transactions.map(item => item.id)).toEqual(['dinner']);
  });

  it("keeps a receipt out with its row: a reimbursed lunch's receipt is no spending either", () => {
    const result = keepConfirmed({
      transactions: [{ id: 'lunch', isVerified: true, transferPairId: 'pair-reimb' }],
      receipts: [{ ...receipt('rc-lunch', 'approved'), transactionId: 'lunch' }],
    });

    expect(result.receipts).toEqual([]);
  });

  it('counts a purchase once when its scan row became a confirmed duplicate of the bank row', () => {
    const result = keepConfirmed({
      transactions: [
        { id: 'bank-row', isVerified: true, isDuplicate: false },
        { id: 'scan-row', isVerified: true, isDuplicate: true },
      ],
      receipts: [{ ...receipt('rc-scan', 'approved'), transactionId: 'scan-row' }],
    });

    expect(result.transactions.map(item => item.id)).toEqual(['bank-row']);
    expect(result.receipts).toEqual([]);
  });

  it('leaves out rows of a statement still being read or that failed, as the server does', () => {
    const statements: StatementMeta[] = [
      { id: 'read', fileName: 'read.pdf', status: 'completed' },
      { id: 'reading', fileName: 'reading.pdf', status: 'processing' },
      { id: 'failed', fileName: 'failed.pdf', status: 'error' },
    ];
    const result = keepConfirmed({
      statements,
      transactions: [
        { id: 'on-read', isVerified: true, statementId: 'read' },
        { id: 'on-reading', isVerified: true, statementId: 'reading' },
        { id: 'on-failed', isVerified: true, statementId: 'failed' },
        { id: 'cash', isVerified: true, statementId: null },
      ],
      receipts: [{ ...receipt('rc-failed', 'approved'), transactionId: 'on-failed' }],
    });

    expect(result.transactions.map(item => item.id)).toEqual(['on-read', 'cash']);
    expect(result.receipts).toEqual([]);
  });

  it("leaves out a loan payment's interest while the payment does not count, as the server does", () => {
    const statements: StatementMeta[] = [
      { id: 'read', fileName: 'read.pdf', status: 'completed' },
      { id: 'failed', fileName: 'failed.pdf', status: 'error' },
    ];
    const result = keepConfirmed({
      statements,
      transactions: [
        { id: 'payment-ok', isVerified: true, statementId: 'read', transferPairId: 'pair-1' },
        { id: 'interest-ok', isVerified: true, loanInterestOfId: 'payment-ok' },
        { id: 'payment-failed', isVerified: true, statementId: 'failed' },
        { id: 'interest-failed', isVerified: true, loanInterestOfId: 'payment-failed' },
        { id: 'payment-dup', isVerified: true, isDuplicate: true },
        { id: 'interest-dup', isVerified: true, loanInterestOfId: 'payment-dup' },
        { id: 'interest-trashed', isVerified: true, loanInterestOfId: 'payment-in-trash' },
      ],
      receipts: [],
    });

    expect(result.transactions.map(item => item.id)).toEqual(['interest-ok']);
  });

  it('counts money paid back for an expense only while the expense counts', () => {
    const dinner: Transaction = { id: 'dinner', isVerified: true, transactionType: 'expense' };
    const loan: Transaction = {
      id: 'loan',
      isVerified: true,
      transactionType: 'expense',
      cryptoWalletId: 'wallet-1',
    };
    const car: Transaction = {
      id: 'car',
      isVerified: true,
      transactionType: 'expense',
      excludedFromBudgets: true,
    };
    const back = (id: string, reimbursementOfId: string, crypto = false): Transaction => ({
      id,
      isVerified: true,
      transactionType: 'income',
      reimbursementOfId,
      cryptoWalletId: crypto ? 'wallet-1' : null,
    });
    const result = keepConfirmed({
      transactions: [
        dinner,
        loan,
        car,
        back('dinner-back-in-crypto', 'dinner', true),
        back('loan-back', 'loan'),
        back('car-back', 'car'),
        back('trashed-back', 'on-a-trashed-statement'),
      ],
      receipts: [],
    });

    expect(result.transactions.map(item => item.id)).toEqual(['dinner', 'dinner-back-in-crypto']);
  });
});
