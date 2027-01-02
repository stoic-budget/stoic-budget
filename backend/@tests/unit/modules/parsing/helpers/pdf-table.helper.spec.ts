import {
  getExcludedColumnIndexes,
  mapPdfTableRowsToTransactions,
  pickReconciledTransactions,
} from '@/modules/parsing/helpers/pdf-table.helper';
import type { ParsedTransaction } from '@/modules/parsing/interfaces/parsed-statement.interface';

describe('pdf-table.helper', () => {
  it('collects excluded column indexes for the provided keys', () => {
    expect(
      getExcludedColumnIndexes(
        {
          date: 0,
          document: 1,
          debit: 5,
          credit: 6,
          purpose: 7,
        },
        ['date', 'document', 'debit', 'credit', 'purpose'],
      ),
    ).toEqual(new Set([0, 1, 5, 6, 7]));
  });

  it('starts a row on a date printed without a leading zero, not gluing it to the row above', () => {
    const transactions = mapPdfTableRowsToTransactions([
      ['Дата', 'Назначение', 'Дебет', 'Кредит'],
      ['04.11.2025', 'ACME Store - Wireless Buds', '1 250,50', ''],
      ['5.11.2025', 'ACME Cafe - Lunch', '300,00', ''],
      ['6.1.2025 14:05:00', 'ACME Market - Weekly', '', '75,00'],
    ]);

    expect(transactions.map(t => [t.transactionDate, t.paymentPurpose, t.debit, t.credit])).toEqual([
      [new Date(2025, 10, 4), 'ACME Store - Wireless Buds', 1250.5, undefined],
      [new Date(2025, 10, 5), 'ACME Cafe - Lunch', 300, undefined],
      [new Date(2025, 0, 6, 14, 5, 0), 'ACME Market - Weekly', undefined, 75],
    ]);
  });

  it('keeps a purpose line that quotes a date without leading zeros on the row above', () => {
    const transactions = mapPdfTableRowsToTransactions([
      ['Дата', 'Назначение', 'Дебет', 'Кредит'],
      ['04.11.2025', 'Оплата по договору', '1 000,00', ''],
      ['', 'от 1.10.2025 за ноябрь', '', ''],
      ['05.11.2025', 'ACME Cafe', '300,00', ''],
    ]);

    expect(transactions.map(t => [t.transactionDate, t.debit])).toEqual([
      [new Date(2025, 10, 4), 1000],
      [new Date(2025, 10, 5), 300],
    ]);
  });

  it('keeps a purpose wrapped just before an unpadded date on the row above', () => {
    const transactions = mapPdfTableRowsToTransactions([
      ['Дата', 'Назначение', 'Дебет', 'Кредит'],
      ['04.11.2025', 'Оплата по счету 15 от', '1 000,00', ''],
      ['', '1.10.2025', '', ''],
      ['05.11.2025', 'ACME Cafe', '300,00', ''],
    ]);

    expect(transactions.map(t => [t.transactionDate, t.debit])).toEqual([
      [new Date(2025, 10, 4), 1000],
      [new Date(2025, 10, 5), 300],
    ]);
  });

  it('keeps a purpose line that quotes a padded date on the row above', () => {
    const transactions = mapPdfTableRowsToTransactions([
      ['Дата', 'Назначение', 'Дебет', 'Кредит'],
      ['04.11.2025', 'Оплата по договору', '1 000,00', ''],
      ['', 'от 01.10.2025 за ноябрь', '', ''],
      ['05.11.2025', 'ACME Cafe', '300,00', ''],
    ]);

    expect(transactions.map(t => [t.transactionDate, t.debit])).toEqual([
      [new Date(2025, 10, 4), 1000],
      [new Date(2025, 10, 5), 300],
    ]);
  });

  it('keeps a purpose wrapped just before a padded date on the row above', () => {
    const transactions = mapPdfTableRowsToTransactions([
      ['Дата', 'Назначение', 'Дебет', 'Кредит'],
      ['04.11.2025', 'Оплата по счету 15 от', '1 000,00', ''],
      ['', '01.10.2025 за ноябрь', '', ''],
      ['05.11.2025', 'ACME Cafe', '300,00', ''],
    ]);

    expect(transactions.map(t => [t.transactionDate, t.debit])).toEqual([
      [new Date(2025, 10, 4), 1000],
      [new Date(2025, 10, 5), 300],
    ]);
  });

  it('still takes a row with its own amount whose date is only in the purpose', () => {
    const transactions = mapPdfTableRowsToTransactions([
      ['Дата', 'Назначение', 'Дебет', 'Кредит'],
      ['04.11.2025', 'Оплата по договору', '1 000,00', ''],
      ['', 'Комиссия за перевод 04.11.2025', '15,00', ''],
      ['05.11.2025', 'ACME Cafe', '300,00', ''],
    ]);

    expect(transactions.map(t => [t.transactionDate, t.debit])).toEqual([
      [new Date(2025, 10, 4), 1000],
      [new Date(2025, 10, 4), 15],
      [new Date(2025, 10, 5), 300],
    ]);
  });

  it.each([
    '15,00 ₸',
    '€15.00',
    '15.00 CR',
    '(15,00)',
    '15,00 тг',
    '15.00-',
    '15,00 руб.',
    '15,00 тенге',
    '15,00 р.',
    '15,00 грн',
    '15,00 ₴',
    '15,00 сом',
    '15,00 zł',
    '15,00 Kč',
    '15,00 ₪',
    'US$ 15.00',
    '15,00 kzt',
    '15.00 Dr',
    '15.00 cr',
    '15,00*',
    '−15,00',
    '–15,00',
  ])(
    'still takes a fee row dated only in its purpose when its amount is "%s"',
    fee => {
      const transactions = mapPdfTableRowsToTransactions([
        ['Дата', 'Назначение', 'Дебет', 'Кредит'],
        ['04.11.2025', 'Оплата по договору', '1 000,00', ''],
        ['', 'Комиссия за перевод 04.11.2025', fee, ''],
      ]);

      expect(transactions.map(t => t.transactionDate)).toEqual([
        new Date(2025, 10, 4),
        new Date(2025, 10, 4),
      ]);
    },
  );

  it('keeps every row of a page whose columns shifted by one', () => {
    const transactions = mapPdfTableRowsToTransactions([
      ['Дата', 'Назначение', 'Дебет', 'Кредит'],
      ['04.11.2025', 'Оплата по договору', '1 000,00', ''],
      ['', '05.11.2025', 'ACME Cafe', '300,00'],
      ['', '06.11.2025', 'ACME Store', '', '500,00'],
    ]);

    expect(transactions.map(t => t.transactionDate)).toEqual([
      new Date(2025, 10, 4),
      new Date(2025, 10, 5),
      new Date(2025, 10, 6),
    ]);
  });

  it('still takes a row whose date slipped into another column beside its text', () => {
    const transactions = mapPdfTableRowsToTransactions([
      ['Дата', 'Документ', 'Назначение', 'Дебет', 'Кредит'],
      ['04.11.2025', 'DOC-1', 'ACME Store', '1 000,00', ''],
      ['', 'DOC-2 05.11.2025', 'ACME Cafe', '300,00', ''],
    ]);

    expect(transactions.map(t => [t.transactionDate, t.debit])).toEqual([
      [new Date(2025, 10, 4), 1000],
      [new Date(2025, 10, 5), 300],
    ]);
  });

  it('leaves a row without a stated currency empty when asked to, not USD (#675)', () => {
    const rows = [
      ['Date', 'Description', 'Amount'],
      ['15.09.2016', 'ACME Market', '-30.00'],
    ];

    expect(mapPdfTableRowsToTransactions(rows, { defaultCurrency: '' })[0].currency).toBe('');
  });

  it('maps debit and credit by their header labels instead of numeric column order', () => {
    const transactions = mapPdfTableRowsToTransactions([
      ['Назначение', 'Кредит', 'Дата', 'Контрагент', 'Дебет', 'Номер'],
      ['Оплата услуг', '', '05.01.2024', 'Поставщик', '1 250,50', 'DOC-1'],
      ['Возврат', '300,00', '06.01.2024', 'Клиент', '', 'DOC-2'],
    ]);

    expect(transactions).toEqual([
      expect.objectContaining({
        documentNumber: 'DOC-1',
        debit: 1250.5,
        credit: undefined,
        counterpartyName: 'Поставщик',
        paymentPurpose: 'Оплата услуг',
      }),
      expect.objectContaining({
        documentNumber: 'DOC-2',
        debit: undefined,
        credit: 300,
        counterpartyName: 'Клиент',
        paymentPurpose: 'Возврат',
      }),
    ]);
  });

  it('passes a row dated a day its month lacks on as a lost row, not into the row above (#2172)', () => {
    const transactions = mapPdfTableRowsToTransactions([
      ['Назначение', 'Кредит', 'Дата', 'Контрагент', 'Дебет', 'Номер'],
      ['Оплата заказа', '', '05.02.2026', 'ACME Store', '120,00', 'DOC-1'],
      ['Аренда', '', '31.02.2026', 'Member One', '900,00', 'DOC-2'],
    ]);

    expect(transactions.map(row => row.paymentPurpose)).toEqual(['Оплата заказа', 'Аренда']);
    expect(transactions.map(row => row.debit)).toEqual([120, 900]);
    expect(transactions.map(row => Number.isNaN(row.transactionDate.getTime()))).toEqual([
      false,
      true,
    ]);
  });

  it('skips the "1 2 3 … 9" column-numbering row under the header', () => {
    const transactions = mapPdfTableRowsToTransactions([
      ['Номер документа', 'Дата операции', 'Дебет', 'Кредит', 'Назначение платежа'],
      ['1', '2', '3', '4', '5'],
      ['84093716', '25.11.2025 23:59:59', '200', '', 'Бонусы'],
    ]);

    expect(transactions).toHaveLength(1);
    expect(transactions[0]).toEqual(expect.objectContaining({ documentNumber: '84093716', debit: 200 }));
  });

  it('takes the BIN from the cell that starts with it, not from a purpose quoting one', () => {
    const transactions = mapPdfTableRowsToTransactions([
      ['Дата', 'Номер', 'Наименование', 'Реквизиты', 'Дебет', 'Кредит', 'Назначение платежа'],
      [
        '27.11.2025 09:24',
        '7343263',
        'АО "Bereke Bank"',
        'БИН: 051041002766 KZ33914044601KZ0028P',
        '385,12',
        '',
        'Внешний перевод, ИП Памир, БИН 620504499044',
      ],
      [
        '27.11.2025 16:24',
        '7343683',
        'АО "Bereke Bank"',
        'БИН: 051041002766 KZ33914044601KZ0028P',
        '400,00',
        '',
        'Внешний перевод, ИП Памир, БИН 620504499044',
      ],
    ]);

    expect(transactions[0]).toEqual(
      expect.objectContaining({
        counterpartyBin: '051041002766',
        counterpartyAccount: 'KZ33914044601KZ0028P',
        paymentPurpose: 'Внешний перевод, ИП Памир, БИН 620504499044',
      }),
    );
  });
});

describe('pickReconciledTransactions', () => {
  const tx = (debit?: number, credit?: number) =>
    ({ transactionDate: new Date(2025, 0, 1), debit, credit }) as ParsedTransaction;

  it('picks the attempt that carries the opening balance to the closing one', () => {
    const misread = [tx(100), tx(3, 4)];
    const correct = [tx(100), tx(undefined, 50)];

    expect(pickReconciledTransactions([misread, correct], 1000, 950)).toBe(correct);
  });

  it('never unions attempts: without a reconciling one the first non-empty wins', () => {
    const first = [tx(100)];
    const second = [tx(100), tx(7)];

    expect(pickReconciledTransactions([[], first, second], 1000, 1)).toBe(first);
    expect(pickReconciledTransactions([[], first, second], null, null)).toBe(first);
    expect(pickReconciledTransactions([[], []], 1000, 900)).toEqual([]);
  });
});
