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

  it('keeps the second line of a wrapped purpose', () => {
    const transactions = mapPdfTableRowsToTransactions([
      ['Дата', 'Назначение', 'Дебет', 'Кредит'],
      ['04.11.2025', 'Оплата по договору', '1 000,00', ''],
      ['', 'за ноябрь', '', ''],
      ['05.11.2025', 'ACME Cafe', '300,00', ''],
    ]);

    expect(transactions.map(t => t.paymentPurpose)).toEqual(['Оплата по договору за ноябрь', 'ACME Cafe']);
  });

  it('puts a wrapped purpose line ahead of the КНП code', () => {
    const transactions = mapPdfTableRowsToTransactions([
      ['Дата', 'Назначение', 'КНП', 'Дебет', 'Кредит'],
      ['04.11.2025', 'Оплата по договору', '859', '1 000,00', ''],
      ['', 'за ноябрь', '', '', ''],
    ]);

    expect(transactions.map(t => t.paymentPurpose)).toEqual(['Оплата по договору за ноябрь КНП 859']);
  });

  it('does not add a header repeated on the next page to the purpose above it', () => {
    const header = ['Дата', 'Назначение платежа', 'Дебет', 'Кредит'];
    const transactions = mapPdfTableRowsToTransactions([
      header,
      ['04.11.2025', 'Оплата по договору', '1 000,00', ''],
      header,
      ['05.11.2025', 'ACME Cafe', '300,00', ''],
    ]);

    expect(transactions.map(t => t.paymentPurpose)).toEqual(['Оплата по договору', 'ACME Cafe']);
  });

  it('keeps the rest of a row split by a page break after the repeated header', () => {
    const header = ['Дата', 'Назначение платежа', 'Дебет', 'Кредит'];
    const transactions = mapPdfTableRowsToTransactions([
      header,
      ['04.11.2025', 'Оплата по договору', '1 000,00', ''],
      header,
      ['', 'за ноябрь', '', ''],
      ['05.11.2025', 'ACME Cafe', '300,00', ''],
    ]);

    expect(transactions.map(t => t.paymentPurpose)).toEqual([
      'Оплата по договору за ноябрь',
      'ACME Cafe',
    ]);
  });

  it('keeps the rest of a split row after blank grid rows at the foot of a ruled page', () => {
    const header = ['Дата', 'Назначение', 'Расход'];
    const blank = ['', '', ''];
    const transactions = mapPdfTableRowsToTransactions([
      header,
      ['04.11.2025', 'Оплата по договору', '1 000,00'],
      ['', 'за ноябрь', ''],
      ['05.11.2025', 'ACME Cafe', '300,00'],
      blank,
      blank,
      header,
      ['', 'Example City', ''],
      ['06.11.2025', 'ACME Store', '500,00'],
    ]);

    expect(transactions.map(t => t.paymentPurpose)).toEqual([
      'Оплата по договору за ноябрь',
      'ACME Cafe Example City',
      'ACME Store',
    ]);
  });

  describe('a table without ruling lines', () => {
    const header = ['Дата', 'Назначение', 'Расход'];
    const gap = ['', '', ''];
    const title = ['Выписка по счету', '', ''];
    const purposes = (rows: string[][]) =>
      mapPdfTableRowsToTransactions(rows).map(t => t.paymentPurpose);

    it('keeps the page number and the page title out of the last payment of a page', () => {
      expect(
        purposes([
          title,
          gap,
          header,
          gap,
          ['04.11.2025', 'ACME Cafe', '300,00'],
          ['', 'Example City', ''],
          gap,
          ['', 'Страница 1 из 2', ''],
          title,
          gap,
          header,
          gap,
          ['05.11.2025', 'ACME Store', '500,00'],
        ]),
      ).toEqual(['ACME Cafe Example City', 'ACME Store']);
    });

    it('stops at the page title met again even without a gap before it', () => {
      const centredTitle = ['', 'Выписка по счету', ''];
      expect(
        purposes([
          centredTitle,
          header,
          ['04.11.2025', 'ACME Cafe', '300,00'],
          ['', 'Example City', ''],
          centredTitle,
          header,
          ['05.11.2025', 'ACME Store', '500,00'],
        ]),
      ).toEqual(['ACME Cafe Example City', 'ACME Store']);
    });

    it('keeps the second line of a heading repeated on the next page out', () => {
      const headingLine2 = ['', 'платежа', ''];
      expect(
        purposes([
          header,
          headingLine2,
          ['04.11.2025', 'ACME Cafe', '300,00'],
          ['', 'Example City', ''],
          header,
          headingLine2,
          ['05.11.2025', 'ACME Store', '500,00'],
        ]),
      ).toEqual(['ACME Cafe Example City', 'ACME Store']);
    });

    it('keeps wrapped lines when loose line spacing leaves a gap between every two lines', () => {
      expect(
        purposes([
          header,
          gap,
          ['04.11.2025', 'Payment number seven', '1 000,00'],
          gap,
          ['', 'for November', ''],
          gap,
          ['05.11.2025', 'ACME Cafe', '300,00'],
          gap,
          ['', 'Example City', ''],
          gap,
          ['', 'Страница 1 из 2', ''],
          gap,
          header,
          gap,
          ['06.11.2025', 'ACME Store', '500,00'],
        ]),
      ).toEqual(['Payment number seven for November', 'ACME Cafe Example City', 'ACME Store']);
    });

    it('stays loose when one row split by a page break sits right under the previous line', () => {
      expect(
        purposes([
          header,
          gap,
          ['04.11.2025', 'Payment number seven', '1 000,00'],
          gap,
          ['', 'for November', ''],
          gap,
          ['05.11.2025', 'ACME Cafe', '300,00'],
          gap,
          ['', 'Example City', ''],
          ['', 'Example Street 5', ''],
          gap,
          ['06.11.2025', 'ACME Store', '500,00'],
          gap,
          ['', 'second line', ''],
        ]),
      ).toEqual([
        'Payment number seven for November',
        'ACME Cafe Example City Example Street 5',
        'ACME Store second line',
      ]);
    });

    it('keeps the rest of a split row after a repeated header with gaps around it', () => {
      expect(
        purposes([
          header,
          gap,
          ['04.11.2025', 'Payment number seven', '1 000,00'],
          ['', 'for November', ''],
          gap,
          ['05.11.2025', 'ACME Cafe', '300,00'],
          gap,
          header,
          gap,
          ['', 'Example City', ''],
          gap,
          ['06.11.2025', 'ACME Store', '500,00'],
        ]),
      ).toEqual(['Payment number seven for November', 'ACME Cafe Example City', 'ACME Store']);
    });

    it.each([
      'Страница: 1 из 2',
      'Page 1 of 2',
      'стр. 1',
      'Бет 1 / 2',
      '1-бет',
      'Лист 2',
      '1 / 2',
      '- 1 -',
    ])('keeps the page number %s out of a purpose', pageNumber => {
      expect(
        purposes([
          header,
          gap,
          ['04.11.2025', 'ACME Cafe', '300,00'],
          gap,
          ['', 'Example City', ''],
          gap,
          ['', pageNumber, ''],
          gap,
          ['05.11.2025', 'ACME Store', '500,00'],
        ]),
      ).toEqual(['ACME Cafe Example City', 'ACME Store']);
    });

    it('does not join the first line of the next payment to the one above it', () => {
      expect(
        purposes([
          header,
          gap,
          ['04.11.2025', 'Payment number seven', '1 000,00'],
          ['', 'for November', ''],
          gap,
          ['', 'ACME Cafe', ''],
          ['05.11.2025', 'Example City', '300,00'],
        ]),
      ).toEqual(['Payment number seven for November', 'Example City']);
    });
  });

  it('does not add the next payment above its date with centred two-line cells', () => {
    const transactions = mapPdfTableRowsToTransactions([
      ['Дата', 'Назначение', 'Расход'],
      ['04.11.2025', 'за ноябрь', '1 000,00'],
      ['', '', ''],
      ['', 'ACME Cafe', ''],
      ['05.11.2025', 'город Алматы', '300,00'],
      ['', '', ''],
      ['', 'ACME Store', ''],
      ['06.11.2025', 'склад', '200,00'],
    ]);

    expect(transactions.map(t => t.paymentPurpose)).toEqual(['за ноябрь', 'город Алматы', 'склад']);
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
