import { cents, decimal, element, escapeXml, money, percent } from './einvoice-format';
import type { XRechnungInput } from './xrechnung-writer';

/**
 * A line allowance (BG-27) or charge (BG-28). An allowance carries reason
 * code 95 (UNTDID 5189, discount); a charge only its reason text, which
 * BR-42/BR-44 accept in place of a code.
 */
function lineAllowanceCharge(
  percentValue: number,
  baseCents: number,
  amountCents: number,
  digits: 0 | 2,
): string {
  const charge = amountCents > 0;
  return [
    '<ram:SpecifiedTradeAllowanceCharge>',
    `<ram:ChargeIndicator><udt:Indicator>${charge}</udt:Indicator></ram:ChargeIndicator>`,
    `<ram:CalculationPercent>${percent(Math.abs(percentValue))}</ram:CalculationPercent>`,
    `<ram:BasisAmount>${money(baseCents, digits)}</ram:BasisAmount>`,
    `<ram:ActualAmount>${money(Math.abs(amountCents), digits)}</ram:ActualAmount>`,
    charge ? '' : '<ram:ReasonCode>95</ram:ReasonCode>',
    `<ram:Reason>${charge ? 'Surcharge' : 'Discount'}</ram:Reason>`,
    '</ram:SpecifiedTradeAllowanceCharge>',
  ].join('');
}

export function lineItem(
  line: XRechnungInput['lines'][number],
  index: number,
  digits: 0 | 2,
): string {
  const netCents = cents(line.net);
  const adjustmentCents = line.adjustment ? cents(line.adjustment.amount) : 0;
  // The price is before the adjustment; the line total is price × quantity
  // less the allowance or plus the charge (BR-LIN-04).
  const baseCents = netCents - adjustmentCents;
  const unitPrice = line.quantity === 0 ? 0 : baseCents / 100 / line.quantity;
  return [
    '<ram:IncludedSupplyChainTradeLineItem>',
    `<ram:AssociatedDocumentLineDocument><ram:LineID>${index + 1}</ram:LineID></ram:AssociatedDocumentLineDocument>`,
    `<ram:SpecifiedTradeProduct>${element('ram:Name', line.name)}</ram:SpecifiedTradeProduct>`,
    '<ram:SpecifiedLineTradeAgreement><ram:NetPriceProductTradePrice>',
    `<ram:ChargeAmount>${decimal(unitPrice)}</ram:ChargeAmount>`,
    '</ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement>',
    `<ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="${escapeXml(line.unitCode)}">${decimal(line.quantity)}</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>`,
    '<ram:SpecifiedLineTradeSettlement>',
    '<ram:ApplicableTradeTax><ram:TypeCode>VAT</ram:TypeCode>',
    `<ram:CategoryCode>${line.category}</ram:CategoryCode>`,
    `<ram:RateApplicablePercent>${percent(line.rate)}</ram:RateApplicablePercent>`,
    '</ram:ApplicableTradeTax>',
    line.adjustment && adjustmentCents !== 0
      ? lineAllowanceCharge(line.adjustment.percent, baseCents, adjustmentCents, digits)
      : '',
    `<ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>${money(netCents, digits)}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation>`,
    '</ram:SpecifiedLineTradeSettlement>',
    '</ram:IncludedSupplyChainTradeLineItem>',
  ].join('');
}
