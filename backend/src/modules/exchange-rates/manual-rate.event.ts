/** A workspace entered a rate by hand: stored figures that waited for it can be written again. */
export const MANUAL_RATE_SET = 'exchange-rate.manual-set';

export interface ManualRateSetEvent {
  workspaceId: string;
}
