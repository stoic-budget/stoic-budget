import type { PayeeMode } from '../../entities/payee.entity';

/** What the payee list reads of each payee, with the rows of it the viewer may count. */
export const PAYEE_VIEW_COLUMNS = [
  'payee.id AS id',
  'payee.name AS name',
  'payee.mode AS mode',
  'payee.categoryId AS "categoryId"',
  'payee.countryCode AS "countryCode"',
  'payee.vatId AS "vatId"',
  'payee.vatIdStatus AS "vatIdStatus"',
  'payee.vatIdName AS "vatIdName"',
  'payee.vatIdCheckedAt AS "vatIdCheckedAt"',
  'payee.supplyType AS "supplyType"',
  'payee.logoFile AS "logoFile"',
  'payee.website AS website',
  'COUNT(transaction.id)::int AS "transactionCount"',
  'MAX(transaction.transactionDate) AS "lastSeen"',
];

export type PayeeViewRow = {
  id: string;
  name: string;
  mode: PayeeMode;
  categoryId: string | null;
  countryCode: string | null;
  vatId: string | null;
  vatIdStatus: 'valid' | 'invalid' | null;
  vatIdName: string | null;
  vatIdCheckedAt: Date | string | null;
  supplyType: 'goods' | 'services' | null;
  logoFile: string | null;
  website: string | null;
  transactionCount: number;
  lastSeen: Date | string | null;
};
