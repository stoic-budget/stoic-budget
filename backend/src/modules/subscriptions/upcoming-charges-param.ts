import type { NotificationParam } from '../notifications/notification-params';

/** A charge coming up, as the morning check found it. */
export interface UpcomingCharge {
  vendor: string;
  amount: number;
  currency: string;
  /** YYYY-MM-DD; null when the subscription has no next charge date. */
  chargeDate: string | null;
}

/** The charges of the upcoming notice, each with its day: "is due soon" alone does not say when. */
export function upcomingChargesParam(charges: UpcomingCharge[]): NotificationParam {
  return {
    kind: 'charges',
    items: charges.map(charge => ({
      name: charge.vendor,
      amount: charge.amount,
      currency: charge.currency,
      date: charge.chargeDate ?? undefined,
    })),
  };
}
