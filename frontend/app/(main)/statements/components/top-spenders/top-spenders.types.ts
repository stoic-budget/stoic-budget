import type {
  AggregateSortKey,
  SourceChannel,
  SourceType,
} from '@/app/(main)/statements/components/shared-analytics.utils';

export type { AggregateSortKey };
export type TopSpenderFlowType = 'spend' | 'income';
export type TopSpenderSourceType = SourceType;
export type TopSpenderSourceChannel = SourceChannel;

export type TopSpenderAggregateRow = {
  id: string;
  company: string;
  sourceType: TopSpenderSourceType;
  sourceChannel: TopSpenderSourceChannel;
  flowType: TopSpenderFlowType;
  count: number;
  total: number;
  average: number;
  lastDate: string;
  currency: string;
};
