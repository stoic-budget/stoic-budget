'use client';

import type React from 'react';
import { StartCard } from '@/app/(main)/custom-tables/components/StartCard';
import type { LucideIcon } from '@/app/components/icons';

export interface ReportTemplate {
  id: string;
  name: string;
  description: string;
  icon: LucideIcon;
  category: 'financial' | 'operational' | 'tax';
  formats: Array<'pdf' | 'excel' | 'csv'>;
  /** 'none' for a snapshot of today, where a date range means nothing. Defaults to 'range'. */
  period?: 'range' | 'none';
  /** Wallet and category filters; off for documents that are not a transaction query. */
  scopeFilters?: boolean;
  /** The day / week / month bucket picker. */
  groupBy?: boolean;
  /** Whether the on-screen preview is offered. Defaults to true. */
  preview?: boolean;
  /** A line under the description, e.g. a limit on the period. */
  hint?: string;
}

interface ReportTemplateCardProps {
  template: ReportTemplate;
  onSelect: (template: ReportTemplate) => void;
}

export function ReportTemplateCard({
  template,
  onSelect,
}: ReportTemplateCardProps): React.JSX.Element {
  return (
    <StartCard
      tourId={template.id === 'pnl' ? 'reports-template-pnl' : undefined}
      icon={<template.icon size={30} />}
      name={template.name}
      description={template.description}
      // The balance sheet is a screen of its own, not a dialog.
      hasPopup={template.id === 'balance-sheet' ? undefined : 'dialog'}
      onClick={() => onSelect(template)}
    />
  );
}
