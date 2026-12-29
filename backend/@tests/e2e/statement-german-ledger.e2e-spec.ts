import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { INestApplication } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { BankName, FileType, Statement, StatementStatus } from '../../src/entities/statement.entity';
import { Transaction } from '../../src/entities/transaction.entity';
import { StatementProcessingService } from '../../src/modules/parsing/services/statement-processing.service';
import {
  ENGLISH,
  GERMAN,
  GERMAN_HEADINGS,
  germanLedgerPdf,
} from '../fixtures/parsing/german-ledger-pdf';
import { deleteUserByEmail, e2eTestingModule, registerAccount } from './helpers/e2e-app';

/**
 * A PDF with German column headings (Soll / Haben / Saldo) is imported with
 * its sides and its currency: no description is saved as a currency (#1769).
 */
describe('Importing a German ledger PDF (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let processing: StatementProcessingService;
  const stamp = Date.now();
  const emails: string[] = [];
  const files: string[] = [];

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    processing = moduleFixture.get(StatementProcessingService);
  });

  afterAll(async () => {
    if (dataSource) {
      for (const email of emails) {
        await deleteUserByEmail(dataSource, email);
      }
    }
    await app.close();
    await Promise.all(files.map(file => fs.promises.rm(file, { force: true })));
  });

  it.each([
    ['German', GERMAN],
    ['English', ENGLISH],
  ])('saves money out, money in and EUR over %s descriptions', async (language, descriptions) => {
    const email = `german-ledger-${language.toLowerCase()}-${stamp}@example.com`;
    emails.push(email);
    const owner = await registerAccount(app, email, 'Member One');
    const pdf = await germanLedgerPdf(GERMAN_HEADINGS, descriptions);
    const filePath = path.join(os.tmpdir(), `german-ledger-${stamp}-${language}.pdf`);
    await fs.promises.writeFile(filePath, pdf);
    files.push(filePath);
    const saved = await dataSource.getRepository(Statement).save({
      userId: owner.userId,
      workspaceId: owner.workspaceId,
      fileName: 'kontoauszug.pdf',
      filePath,
      fileType: FileType.PDF,
      fileSize: pdf.length,
      fileHash: `german-ledger-${stamp}-${language}`,
      bankName: BankName.OTHER,
      status: StatementStatus.UPLOADED,
      currency: 'USD',
    });

    const statement = await processing.processStatement(saved.id);
    const rows = await dataSource.getRepository(Transaction).find({
      where: { statementId: statement.id, workspaceId: owner.workspaceId },
      order: { transactionDate: 'ASC' },
    });

    expect(statement).toMatchObject({ currency: 'EUR' });
    expect(Number(statement.balanceStart)).toBe(2500);
    expect(Number(statement.balanceEnd)).toBe(3994.29);
    expect(
      rows.map(row => [
        row.debit === null ? null : Number(row.debit),
        row.credit === null ? null : Number(row.credit),
        row.currency,
      ]),
    ).toEqual([
      [1240.5, null, 'EUR'],
      [null, 3200, 'EUR'],
      [85.2, null, 'EUR'],
      [400, null, 'EUR'],
      [null, 19.99, 'EUR'],
    ]);
  });
});
