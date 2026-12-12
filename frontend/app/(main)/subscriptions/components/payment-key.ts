/** A list key for a payment typed in. Not crypto.randomUUID: missing on plain-http instances. */
export const newPaymentKey = (): string =>
  `manual-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
