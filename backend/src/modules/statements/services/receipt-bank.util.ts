import { BankName } from '../../../entities/statement.entity';

const VENDOR_TO_BANK: { pattern: RegExp; bank: BankName }[] = [
  { pattern: /\bkaspi\b/i, bank: BankName.KASPI },
  { pattern: /\bкаспи/i, bank: BankName.KASPI },
  { pattern: /\bbereke\b/i, bank: BankName.BEREKE_NEW },
  { pattern: /\bбереке/i, bank: BankName.BEREKE_NEW },
  { pattern: /\bhapoalim\b/i, bank: BankName.HAPOALIM },
];

/** The bank a receipt's shop name stands for, as a bank's own payment receipt does. */
export function bankOfVendor(vendor: string): BankName {
  return VENDOR_TO_BANK.find(({ pattern }) => pattern.test(vendor))?.bank ?? BankName.OTHER;
}
