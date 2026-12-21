import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import { Transaction, TransactionType } from '../../../entities/transaction.entity';
import { bookTransferFee, feeBetween } from '../helpers/transfer-fee';

/** Books what a transfer lost on the way (500.00 sent, 497.50 received) as spending. */
@Injectable()
export class TransferFeeService {
  constructor(
    @InjectRepository(Transaction) private readonly transactions: Repository<Transaction>,
  ) {}

  /** Refuses before anything is linked when these two rows do not differ by a small fee. */
  async check(workspaceId: string, idA: string, idB: string): Promise<void> {
    const legs = await this.transactions.find({ where: { workspaceId, id: In([idA, idB]) } });
    const outgoing = legs.find(leg => leg.transactionType === TransactionType.EXPENSE);
    const incoming = legs.find(leg => leg.transactionType === TransactionType.INCOME);
    if (!(outgoing && incoming) || feeBetween(outgoing, incoming) === null) {
      throw new BadRequestException(appError('TRANSFER_FEE_NOT_APPLICABLE'));
    }
  }

  /** One fee row per pair (see `bookTransferFee`); refuses when the legs do not differ by a small fee. */
  async book(workspaceId: string, transferPairId: string): Promise<number> {
    const fee = await this.transactions.manager.transaction(manager =>
      bookTransferFee(manager, workspaceId, transferPairId),
    );
    if (fee === null) throw new BadRequestException(appError('TRANSFER_FEE_NOT_APPLICABLE'));
    return fee;
  }
}
