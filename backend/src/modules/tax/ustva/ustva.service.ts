import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, IsNull, Not, Repository } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import { countedWhere } from '../../../common/utils/counted-transactions.util';
import { currencyCodeOrDefault, currencyOrOwn } from '../../../common/utils/currency.util';
import { roundToScale } from '../../../common/utils/money.util';
import { canReadPrivate } from '../../../common/utils/transaction-privacy.util';
import { TaxFilingPeriod } from '../../../entities/tax-jurisdiction.entity';
import { Transaction } from '../../../entities/transaction.entity';
import { VatStatus, vatStatusOn, Workspace } from '../../../entities/workspace.entity';
import { ExchangeRatesService } from '../../exchange-rates/exchange-rates.service';
import { rateOrNull } from '../../exchange-rates/rate-lookup';
import { toDateOnly } from '../jurisdictions.service';
import { ratedInvoiceRows, withRated } from '../rated-invoice-rows';
import { unratedInvoiceRows } from '../unrated-invoice-rows';
import { vatFiguresOf } from '../vat-figures';
import { type VatPart, vatRowsOf } from '../vat-parts';
import { WorkspaceTaxSettingsService } from '../workspace-tax-settings.service';
import { buildUstva, type SupplyType, type UstvaForm, type UstvaRow } from './ustva-form';

export type UstvaUnsupportedReason =
  | 'not_germany'
  | 'not_registered'
  | 'form_year_unknown'
  | 'period_spans_years';

export interface UstvaResult {
  /** NULL when the form can be filled; otherwise why not. */
  unsupported: UstvaUnsupportedReason | null;
  form: UstvaForm | ReturnType<typeof withoutAmounts> | null;
  /** Rows left out for want of an exchange rate; the form is incomplete while any are. */
  missingRates: Array<{ transactionId: string; date: string; currency: string }>;
  /**
   * The last monthly return of the year under a standing extension: the
   * Sondervorauszahlung paid in February is deducted on line 49 (Kz 39),
   * which Seneca does not know.
   */
  sondervorauszahlungDue: boolean;
}

/**
 * Reads a period's assessed transactions into the German VAT advance return
 * (see ustva-form.ts). Uses the same rows as the VAT return — counted, not a
 * transfer between own accounts, assessed at a rate — and converts each at
 * its own date's rate, as the return does.
 */
/** The form with its boxes and rows to place, and no sum among them. */
function withoutAmounts(form: UstvaForm) {
  return {
    ...form,
    fields: form.fields.map(field => ({ ...field, amount: null })),
    kz83: null,
    open: form.open.map(item => ({ ...item, net: null, tax: null })),
  };
}

@Injectable()
export class UstvaService {
  constructor(
    @InjectRepository(Workspace)
    private readonly workspaceRepository: Repository<Workspace>,
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    private readonly exchangeRatesService: ExchangeRatesService,
    private readonly taxSettingsService: WorkspaceTaxSettingsService,
  ) {}

  async build(workspaceId: string, periodStart: string, periodEnd: string): Promise<UstvaResult> {
    const day = /^\d{4}-\d{2}-\d{2}$/;
    if (!(day.test(periodStart) && day.test(periodEnd))) {
      throw new BadRequestException(appError('TAX_USTVA_PERIOD_FORMAT'));
    }
    const result = (unsupported: UstvaUnsupportedReason): UstvaResult => ({
      unsupported,
      form: null,
      missingRates: [],
      sondervorauszahlungDue: false,
    });

    const workspace = await this.workspaceRepository.findOne({
      where: { id: workspaceId },
      relations: { taxJurisdiction: true },
    });
    if (workspace?.taxJurisdiction?.code !== 'DE') {
      return result('not_germany');
    }
    // Registered on either end of the period: a return stays possible for a
    // quarter registered then, after a later switch away.
    if (
      ![periodStart, periodEnd].some(day => vatStatusOn(workspace, day) === VatStatus.REGISTERED)
    ) {
      return result('not_registered');
    }
    const year = Number(periodStart.slice(0, 4));
    if (Number(periodEnd.slice(0, 4)) !== year) {
      return result('period_spans_years');
    }

    const { rows, missingRates } = await this.rowsOf(
      workspaceId,
      periodStart,
      periodEnd,
      currencyCodeOrDefault(workspace.currency),
    );
    const form = buildUstva(year, rows);
    if (!form) {
      return result('form_year_unknown');
    }

    const filing = await this.taxSettingsService.getVatFiling(workspaceId);
    return {
      unsupported: null,
      // No rate, no figure: a Kennzahl short of a row must not be typed into ELSTER.
      form: missingRates.length > 0 ? withoutAmounts(form) : form,
      missingRates,
      sondervorauszahlungDue:
        filing.extension &&
        filing.frequency === TaxFilingPeriod.MONTHLY &&
        periodEnd.slice(5, 7) === '12',
    };
  }

  private async rowsOf(
    workspaceId: string,
    periodStart: string,
    periodEnd: string,
    ownCurrency: string,
  ) {
    const period = {
      workspaceId,
      transferPairId: IsNull(),
      transactionDate: Between(new Date(periodStart), new Date(periodEnd)),
    };
    // A row paying an invoice with no rate for its day has no figures at all: it is missing too.
    const waiting = await unratedInvoiceRows(
      this.transactionRepository,
      workspaceId,
      periodStart,
      periodEnd,
      { rates: this.exchangeRatesService, currency: 'EUR' },
    );
    const to = ownCurrency === 'EUR' ? undefined : 'EUR';

    // Assessed at a rate, or carrying tax with none (invoices at several rates, see vat-parts; a
    // tax rate since deleted): the same rows the VAT return takes by their tax.
    const stored = await this.transactionRepository.find({
      where: [
        ...countedWhere({ ...period, taxRateId: Not(IsNull()) }),
        ...countedWhere({ ...period, taxAmount: Not(IsNull()) }),
      ],
      relations: { taxRate: true, category: true, privateCategory: true },
      order: { transactionDate: 'ASC' },
    });
    // Rows whose rate has arrived since they were left waiting; this read writes nothing.
    const rated = await ratedInvoiceRows(
      this.transactionRepository,
      workspaceId,
      periodStart,
      periodEnd,
    );
    const ratedIds = new Set(rated.map(row => row.id));
    const transactions = withRated(stored, rated);

    const payeeIds = [...new Set(transactions.map(row => row.payeeId).filter(Boolean))];
    const payees: Array<{ id: string; name: string; supply_type: SupplyType | null }> =
      payeeIds.length > 0
        ? await this.transactionRepository.manager.query(
            'SELECT id, name, supply_type FROM payees WHERE workspace_id = $1 AND id = ANY($2)',
            [workspaceId, payeeIds],
          )
        : [];
    const payeeOf = new Map(payees.map(payee => [payee.id, payee]));

    const rows: UstvaRow[] = [];
    // By row: a row split by rate is one row missing its rate, not one per part.
    const missingRates = new Map<string, UstvaResult['missingRates'][number]>();
    for (const { counterparty: _, confirmedAt: __, ...gap } of waiting.missing) {
      if (ratedIds.has(gap.transactionId)) continue;
      missingRates.set(`${gap.transactionId}:${gap.currency}`, gap);
    }
    for (const { transaction, figures } of await vatRowsOf(
      this.transactionRepository.manager,
      transactions,
    )) {
      // Lines an invoice charged no VAT on are not on the form. A row with tax
      // and no rate (its split no longer adds up) goes on as an open item.
      if (figures.ratePercent === null && figures.tax === 0) continue;
      const currency = currencyOrOwn(transaction.currency, ownCurrency);
      const rate = await this.rateToEuro(currency, transaction, workspaceId);
      if (rate === null) {
        missingRates.set(`${transaction.id}:${currency}`, {
          transactionId: transaction.id,
          date: toDateOnly(transaction.transactionDate),
          currency,
          ...(to && to !== currency ? { to } : {}),
        });
        continue;
      }
      rows.push(rowOf(transaction, rate, payeeOf.get(transaction.payeeId ?? ''), figures));
    }
    return { rows, missingRates: [...missingRates.values()] };
  }

  /** Never `getRate`: it answers 1 when it has no rate. */
  private rateToEuro(
    currency: string,
    transaction: Transaction,
    workspaceId: string,
  ): Promise<number | null> {
    if (currency === 'EUR') {
      return Promise.resolve(1);
    }
    return rateOrNull(
      this.exchangeRatesService,
      currency,
      'EUR',
      workspaceId,
      new Date(transaction.transactionDate),
    );
  }
}

/**
 * One assessed transaction in euros; the notional tax under reverse charge.
 * Its category's type decides the side, so a refund lowers the side it undoes.
 */
export function rowOf(
  transaction: Transaction,
  rate: number,
  payee: { id: string; name: string; supply_type: SupplyType | null } | undefined,
  figures: Omit<VatPart, 'ratePercent'> & { ratePercent?: number | null } = vatFiguresOf(
    transaction,
  ),
): UstvaRow {
  const { reverseCharge, sale, tax, net } = figures;
  // Like the VAT return, the form is the workspace's: a private row still lands
  // on its Kennzahl (the supply type decides which), but without its payee.
  const named = canReadPrivate(transaction, null);
  return {
    transactionId: transaction.id,
    direction: sale ? 'income' : 'expense',
    reverseCharge,
    ratePercent:
      figures.ratePercent === undefined
        ? Number(transaction.taxRate?.rate ?? 0)
        : figures.ratePercent,
    net: roundToScale(net * rate),
    tax: roundToScale(tax * rate),
    payeeId: named ? (payee?.id ?? null) : null,
    payeeName: named ? (payee?.name ?? null) : null,
    supplyType: payee?.supply_type ?? null,
  };
}
