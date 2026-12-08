/** The tax engine's arithmetic lives in the money core, shared with the invoice form. */
export {
  computeTax,
  type TaxBreakdown,
  type TaxInput,
} from '../../contracts/money/pricing';
