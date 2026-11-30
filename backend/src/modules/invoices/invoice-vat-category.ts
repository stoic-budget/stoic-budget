import type { Client } from '../../entities/client.entity';
import { TaxRateKind } from '../../entities/tax-jurisdiction-rate.entity';
import { VatStatus } from '../../entities/workspace.entity';
import type { XRechnungCategory } from '../e-invoices/xrechnung-writer';
import type { LineTaxRate } from './invoice-pricing';

const SMALL_BUSINESS_REASON = 'Kein Ausweis von Umsatzsteuer, da Kleinunternehmer gemäß § 19 UStG';
const NOT_REGISTERED_REASON = 'Nicht umsatzsteuerpflichtig';
const REVERSE_CHARGE_REASON = 'Steuerschuldnerschaft des Leistungsempfängers';
const INTRA_EU_REASON = 'Steuerfreie innergemeinschaftliche Lieferung';

/**
 * The UNCL 5305 category of a line: a reverse-charged rate is a § 13b
 * service (AE) or, for a client supplied with goods, an intra-Community
 * supply (K); an exempt or zero rate says so; a line without a rate is the
 * small business's (§ 19) or an unregistered seller's.
 */
export function categoryOf(
  rate: LineTaxRate | undefined,
  client: Client | null,
  vatStatus: VatStatus,
): { category: XRechnungCategory; percent: number; reason: string | null } {
  if (rate?.isReverseCharge) {
    return client?.supplyType === 'goods'
      ? { category: 'K', percent: 0, reason: INTRA_EU_REASON }
      : { category: 'AE', percent: 0, reason: REVERSE_CHARGE_REASON };
  }
  if (rate?.kind === TaxRateKind.EXEMPT) {
    return { category: 'E', percent: 0, reason: rate.name };
  }
  if (rate && (rate.kind === TaxRateKind.ZERO || rate.rate === 0)) {
    return { category: 'Z', percent: 0, reason: null };
  }
  if (rate) {
    return { category: 'S', percent: rate.rate, reason: null };
  }
  return {
    category: 'E',
    percent: 0,
    reason: vatStatus === VatStatus.SMALL_BUSINESS ? SMALL_BUSINESS_REASON : NOT_REGISTERED_REASON,
  };
}
