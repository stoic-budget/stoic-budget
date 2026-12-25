import type { Receipt, ReceiptStatus } from '../../../entities/receipt.entity';

/** The fields an update touches, so the diff shows only what the user changed. */
export function changedFields(
  receipt: Receipt,
  dto: {
    status?: ReceiptStatus;
    parsedData?: Record<string, unknown>;
    statementId?: string | null;
  },
): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  if (dto.status) {
    fields.status = receipt.status;
  }
  if (dto.statementId !== undefined) {
    fields.statementId = receipt.statementId ?? null;
  }
  if (dto.parsedData) {
    const parsed = (receipt.parsedData ?? {}) as Record<string, unknown>;
    fields.parsedData = Object.fromEntries(
      Object.keys(dto.parsedData).map(key => [key, parsed[key] ?? null]),
    );
  }
  return fields;
}
