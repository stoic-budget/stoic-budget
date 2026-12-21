import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, In, IsNull, type Repository } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { appError } from '../../common/errors/app-error';
import type { AccountStatement } from '../../contracts';
import { formatDay } from '../../contracts/money/day';
import { Statement } from '../../entities/statement.entity';
import { Transaction } from '../../entities/transaction.entity';
import { Wallet } from '../../entities/wallet.entity';
import { normalizeCurrencyCode } from '../exchange-rates/currency-converter';
import { withCurrencyWarning } from '../parsing/helpers/statement-currency.helper';
import { adoptAccountCurrency, foreignStatement } from './assumed-currency';
import { onlyBankStatements } from './bank-statements';
import { linkedSources, sourceOfStatement } from './linked-sources';
import {
  pickWalletBySource,
  pickWalletForAccount,
  realAccountNumber,
} from './wallet-account-match';
import { WalletsService } from './wallets.service';

const toDateOnly = (value: string | Date | null): string | null =>
  value ? formatDay(new Date(value)) : null;

function toAccountStatement(statement: Statement, walletId: string | null): AccountStatement {
  return {
    id: statement.id,
    fileName: statement.fileName,
    bankName: statement.bankName,
    accountNumber: realAccountNumber(statement.accountNumber),
    currency: normalizeCurrencyCode(statement.currency),
    dateFrom: toDateOnly(statement.statementDateFrom),
    dateTo: toDateOnly(statement.statementDateTo),
    balanceStart: statement.balanceStart === null ? null : Number(statement.balanceStart),
    balanceEnd: statement.balanceEnd === null ? null : Number(statement.balanceEnd),
    transactionCount: statement.totalTransactions ?? 0,
    suggestedWalletId: walletId,
  };
}

/** Takes the currency warning (#675) off statements that no longer sit in another currency's account. */
async function dropCurrencyWarnings(
  manager: EntityManager,
  statements: readonly Pick<Statement, 'id' | 'parsingDetails'>[],
  workspaceId: string,
): Promise<void> {
  for (const { id, parsingDetails } of statements) {
    const warnings = parsingDetails?.warnings ?? [];
    const kept = withCurrencyWarning(warnings, null);
    if (kept.length !== warnings.length) {
      await manager.update(Statement, { id, workspaceId }, {
        parsingDetails: { ...parsingDetails, warnings: kept },
      } as QueryDeepPartialEntity<Statement>);
    }
  }
}

/** The statements an account holds, and moving statements into or out of it. */
@Injectable()
export class WalletStatementsService {
  constructor(
    @InjectRepository(Statement)
    private readonly statementRepository: Repository<Statement>,
    private readonly wallets: WalletsService,
  ) {}

  /**
   * Bank statements no account holds yet, each with the account it most likely
   * belongs to. Receipts and manual entries are statements too, but not of a
   * bank account, so they are not offered.
   */
  async unlinked(workspaceId: string): Promise<AccountStatement[]> {
    const [statements, wallets, linked] = await Promise.all([
      onlyBankStatements(
        this.statementRepository
          .createQueryBuilder('statement')
          .where('statement.workspaceId = :workspaceId', { workspaceId })
          .andWhere('statement.walletId IS NULL'),
      )
        .orderBy('statement.statementDateTo', 'DESC', 'NULLS LAST')
        .addOrderBy('statement.createdAt', 'DESC')
        .getMany(),
      this.statementRepository.manager.getRepository(Wallet).find({ where: { workspaceId } }),
      linkedSources(this.statementRepository.manager, workspaceId),
    ]);

    return statements.map(statement => {
      const suggested = realAccountNumber(statement.accountNumber)
        ? pickWalletForAccount(wallets, statement.accountNumber, statement.currency)
        : pickWalletBySource(wallets, linked, sourceOfStatement(statement), statement.currency);
      return toAccountStatement(statement, suggested?.id ?? null);
    });
  }

  /** The statements an account holds, latest first. */
  async of(id: string, workspaceId: string): Promise<AccountStatement[]> {
    const wallet = await this.wallets.findOne(id, workspaceId);
    const statements = await this.statementRepository
      .createQueryBuilder('statement')
      .where('statement.workspaceId = :workspaceId', { workspaceId })
      .andWhere('statement.walletId = :walletId', { walletId: wallet.id })
      .andWhere('statement.deletedAt IS NULL')
      .orderBy('statement.statementDateTo', 'DESC', 'NULLS LAST')
      .addOrderBy('statement.createdAt', 'DESC')
      .getMany();
    return statements.map(statement => toAccountStatement(statement, wallet.id));
  }

  /**
   * Moves statements, with their rows, into the account. A row with no owner
   * yet takes the account's; one somebody already assigned keeps it.
   */
  async attach(
    id: string,
    workspaceId: string,
    statementIds: readonly string[],
  ): Promise<{ attached: number }> {
    const wallet = await this.wallets.findOne(id, workspaceId);
    const ids = [...new Set(statementIds)];
    const statements = await this.statementRepository.find({
      where: { id: In(ids), workspaceId, deletedAt: IsNull() },
      select: { id: true, currency: true, parsingDetails: true },
    });
    if (statements.length !== ids.length) {
      throw new NotFoundException(appError('WALLET_STATEMENT_NOT_FOUND'));
    }
    const walletCurrency = normalizeCurrencyCode(wallet.currency);
    const foreign = await foreignStatement(
      this.statementRepository.manager,
      statements,
      walletCurrency,
      workspaceId,
    );
    if (foreign) {
      throw new BadRequestException(
        appError('WALLET_STATEMENT_CURRENCY_MISMATCH', {
          walletCurrency,
          currency: normalizeCurrencyCode(foreign.currency),
        }),
      );
    }

    await this.statementRepository.manager.transaction(async manager => {
      // Before the statements change hands: a row a rule put in another account
      // than its statement's stays there, the rest follow the statement.
      await manager.query(
        `UPDATE transactions row SET wallet_id = $3
           FROM statements statement
          WHERE statement.id = row.statement_id AND statement.id = ANY($1::uuid[])
            AND row.workspace_id = $2 AND statement.workspace_id = $2
            AND (row.wallet_id IS NULL OR row.wallet_id IS NOT DISTINCT FROM statement.wallet_id)`,
        [ids, workspaceId, wallet.id],
      );
      await manager.update(Statement, { id: In(ids), workspaceId }, { walletId: wallet.id });
      // In an account of its own currency now: a warning that said otherwise goes.
      await dropCurrencyWarnings(manager, statements, workspaceId);
      await adoptAccountCurrency(manager, statements, walletCurrency, workspaceId);
      if (wallet.ownerMemberId) {
        await manager.update(
          Transaction,
          { statementId: In(ids), workspaceId, walletId: wallet.id, ownerMemberId: IsNull() },
          { ownerMemberId: wallet.ownerMemberId },
        );
      }
    });
    return { attached: ids.length };
  }

  /** Takes a statement and its rows back out of the account. */
  async detach(id: string, workspaceId: string, statementId: string): Promise<void> {
    const wallet = await this.wallets.findOne(id, workspaceId);
    const statement = await this.statementRepository.findOne({
      where: { id: statementId, workspaceId, walletId: wallet.id },
      select: { id: true, parsingDetails: true },
    });
    if (!statement) {
      throw new NotFoundException(appError('WALLET_STATEMENT_NOT_FOUND'));
    }
    await this.statementRepository.manager.transaction(async manager => {
      await manager.update(Statement, { id: statement.id, workspaceId }, { walletId: null });
      await dropCurrencyWarnings(manager, [statement], workspaceId);
      await manager.update(
        Transaction,
        { statementId: statement.id, workspaceId, walletId: wallet.id },
        { walletId: null },
      );
    });
  }
}
