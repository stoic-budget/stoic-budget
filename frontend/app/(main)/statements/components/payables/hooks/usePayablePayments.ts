'use client';

import { useQuery } from '@tanstack/react-query';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { type PayablePayment, payablesApi } from '@/app/lib/payables-api';
import { queryKeys } from '@/app/lib/query-keys';

/** The payments recorded against a bill, each with the account its transaction is on. */
export function usePayablePayments(payableId: string): PayablePayment[] {
  const workspaceId = useWorkspaceId();
  const payments = useQuery({
    queryKey: queryKeys.payablePayments({ workspaceId, payableId }),
    queryFn: () => payablesApi.payments(payableId),
    enabled: Boolean(workspaceId),
  });
  return (payments.data ?? []) as PayablePayment[];
}
