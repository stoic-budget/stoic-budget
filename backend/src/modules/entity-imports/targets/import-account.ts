import { BadRequestException, NotFoundException } from '@nestjs/common';
import { appError } from '../../../common/errors/app-error';
import { Wallet } from '../../../entities/wallet.entity';
import { normalizeCurrencyCode } from '../../exchange-rates/currency-converter';
import { linkedSources } from '../../wallets/linked-sources';
import { pickWalletBySource } from '../../wallets/wallet-account-match';
import type { ImportContext } from './target.types';

type ImportAccount = Pick<Wallet, 'id' | 'ownerMemberId'>;

/** The header row as one string, the way the CSV parser keeps it for a statement. */
export function importHeader(headers: readonly string[]): string | undefined {
  const text = headers
    .map(header => header.trim().toLowerCase())
    .filter(Boolean)
    .join(' ');
  return text || undefined;
}

/** The account the person chose for the sheet, or null when they chose none. */
export async function chosenAccount(ctx: ImportContext): Promise<Wallet | null> {
  if (!ctx.walletId) {
    return null;
  }
  const wallet = await ctx.manager.getRepository(Wallet).findOne({
    where: { id: ctx.walletId, workspaceId: ctx.workspaceId },
  });
  if (!wallet) {
    throw new NotFoundException(appError('WALLET_NOT_FOUND'));
  }
  return wallet;
}

/**
 * The account an imported sheet's rows belong to: the one the person chose,
 * which must hold every row's currency, or else the one earlier imports with
 * the same header row went to, when every row is in its currency.
 */
export async function accountOfImport(
  ctx: ImportContext,
  chosen: Wallet | null,
  currencies: readonly string[],
  source: string | null,
): Promise<ImportAccount | null> {
  if (chosen) {
    const held = normalizeCurrencyCode(chosen.currency);
    const other = currencies.find(currency => normalizeCurrencyCode(currency) !== held);
    if (other !== undefined) {
      throw new BadRequestException(
        appError('WALLET_STATEMENT_CURRENCY_MISMATCH', {
          walletCurrency: held,
          currency: normalizeCurrencyCode(other),
        }),
      );
    }
    return chosen;
  }
  if (!source) {
    return null;
  }
  const linked = await linkedSources(ctx.manager, ctx.workspaceId);
  if (linked.length === 0) {
    return null;
  }
  const active = await ctx.manager
    .getRepository(Wallet)
    .find({ where: { workspaceId: ctx.workspaceId, isActive: true } });
  // An account the person did not choose takes the sheet only when every row is in its currency.
  const picked = pickWalletBySource(active, linked, source, currencies[0]);
  const held = normalizeCurrencyCode(picked?.currency);
  return currencies.every(currency => normalizeCurrencyCode(currency) === held) ? picked : null;
}
