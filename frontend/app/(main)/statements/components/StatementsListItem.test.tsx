import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { FALLBACK_CURRENCY } from '@/app/lib/currency';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const documentTypeIconSpy = vi.hoisted(() => vi.fn());
const appLocale = vi.hoisted(() => ({ current: 'en' }));

vi.mock('@/app/i18n', async importOriginal => ({
  ...(await importOriginal<typeof import('@/app/i18n')>()),
  useLocale: () => ({ locale: appLocale.current }),
}));
const pdfThumbnailSpy = vi.hoisted(() => vi.fn());

type IconProps = {
  fileId?: string;
};

vi.mock('@/app/components/DocumentTypeIcon', () => ({
  DocumentTypeIcon: (props: IconProps) => {
    documentTypeIconSpy(props);
    return <div data-testid={`document-type-icon-${props.fileId || 'static'}`} />;
  },
}));

vi.mock('@/app/components/PDFThumbnail', () => ({
  PDFThumbnail: (props: IconProps) => {
    pdfThumbnailSpy(props);
    return <div data-testid={`pdf-thumbnail-${props.fileId || 'static'}`} />;
  },
}));

import { StatementsListItem } from './StatementsListItem';

type StatementsListItemProps = React.ComponentProps<typeof StatementsListItem>;

type Statement = {
  id: string;
  source?: 'statement' | 'scan';
  fileName: string;
  subject?: string;
  sender?: string;
  status: string;
  totalDebit?: number | string | null;
  totalCredit?: number | string | null;
  createdAt: string;
  statementDateFrom?: string | null;
  statementDateTo?: string | null;
  bankName: string;
  fileType: string;
  currency?: string | null;
  receivedAt?: string;
  parsedData?: {
    amount?: number;
    currency?: string;
    vendor?: string;
    date?: string;
  };
};

describe('StatementsListItem', () => {
  let container: HTMLDivElement;
  // Every root is unmounted after its test: a root left mounted let React run
  // scheduled work after the environment was torn down ("window is not defined").
  let roots: Root[] = [];
  const mount = (): Root => {
    const created = createRoot(container);
    roots.push(created);
    return created;
  };

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    documentTypeIconSpy.mockReset();
    pdfThumbnailSpy.mockReset();
    appLocale.current = 'en';
  });

  afterEach(() => {
    act(() => {
      for (const root of roots) {
        root.unmount();
      }
    });
    roots = [];
    container.remove();
    container = null as unknown as HTMLDivElement;
  });

  it('renders an emailed receipt using document layout', () => {
    const root = mount();
    const onView = vi.fn();
    const onIconClick = vi.fn();

    const statement: Statement = {
      id: 'receipt-1',
      source: 'scan',
      fileName: 'Receipt.pdf',
      subject: 'Receipt',
      sender: 'sender@example.com',
      status: 'parsed',
      totalDebit: null,
      totalCredit: null,
      createdAt: '2026-02-01T00:00:00Z',
      statementDateFrom: null,
      statementDateTo: null,
      bankName: 'receipt',
      fileType: 'pdf',
      currency: 'KZT',
      receivedAt: '2026-02-01T00:00:00Z',
      parsedData: {
        amount: 1200,
        currency: 'KZT',
        vendor: 'Shop',
        date: '2026-02-01',
      },
    };

    act(() => {
      root.render(
        <StatementsListItem
          statement={statement}
          viewLabel="View"
          isReceipt
          isProcessing={false}
          merchantLabel="Shop"
          amountLabel="1,200KZT"
          dateLabel="02/01/2026"
          onView={onView}
          onIconClick={onIconClick}
          typeLabel="PDF"
          onToggleSelect={() => undefined}
        />,
      );
    });

    expect(container.textContent).toContain('Shop');
    const viewIcon = container.querySelector('[data-testid="statement-view-icon"]');
    expect(viewIcon).toBeTruthy();
    // The thumbnail stands for the document; the type is a word beside the date.
    expect(container.textContent).toContain('02/01/2026 · PDF');
  });

  it('renders a stacked phone layout next to the column layout', () => {
    const root = mount();

    const statement: Statement = {
      id: 'statement-1',
      source: 'statement',
      fileName: 'Report.pdf',
      status: 'parsed',
      totalDebit: 1200,
      totalCredit: 0,
      createdAt: '2026-02-01T00:00:00Z',
      statementDateFrom: '2026-01-01',
      statementDateTo: '2026-01-31',
      bankName: 'kaspi',
      fileType: 'pdf',
      currency: 'KZT',
    };

    act(() => {
      root.render(
        <StatementsListItem
          statement={statement}
          viewLabel="View"
          isReceipt={false}
          isProcessing={false}
          merchantLabel="Kaspi"
          amountLabel="1,200 KZT"
          dateLabel="01/31/2026"
          onView={() => undefined}
          onIconClick={() => undefined}
          onToggleSelect={() => undefined}
          typeLabel="PDF"
        />,
      );
    });

    // CSS shows one or the other at 768px; the phone row must carry who, how much and when.
    const mobile = container.querySelector('[data-testid="statement-item-mobile-statement-1"]');
    expect(mobile?.querySelector('.seneca-stmt-list-item__mobile-merchant')?.textContent).toBe(
      'Kaspi',
    );
    expect(mobile?.querySelector('.seneca-stmt-list-item__mobile-amount')?.textContent).toBe(
      '1,200 KZT',
    );
    expect(mobile?.textContent).toContain('01/31/2026');
    expect(
      container.querySelector('[data-testid="statement-item-desktop-statement-1"]'),
    ).toBeTruthy();
  });

  it('keeps the whole name on hover where the column cuts it short', () => {
    const root = mount();
    const merchantLabel = 'ACME Leather Folio Case for Tablet Pro Series Twelve Inch';

    act(() => {
      root.render(
        <StatementsListItem
          statement={{
            id: 'receipt-long',
            source: 'scan',
            fileName: 'photo_2026-01-02_10-00-00.jpg',
            status: 'approved',
            createdAt: '2026-01-02T10:00:00Z',
            bankName: 'receipt',
            fileType: 'receipt',
          }}
          viewLabel="View"
          isReceipt
          isProcessing={false}
          merchantLabel={merchantLabel}
          amountLabel="63.00 USD"
          dateLabel="01/02/2026"
          onView={() => undefined}
          onIconClick={() => undefined}
          onToggleSelect={() => undefined}
        />,
      );
    });

    const desktop = container.querySelector('[data-testid="statement-column-receipt-long-merchant"]');
    const mobile = container.querySelector('.seneca-stmt-list-item__mobile-merchant');
    expect(desktop?.querySelector(`[title="${merchantLabel}"]`)?.textContent).toBe(merchantLabel);
    expect(mobile?.getAttribute('title')).toBe(merchantLabel);
  });

  it('uses receipt thumbnail source for local receipts', async () => {
    const root = mount();

    const statement: Statement = {
      id: 'receipt-local-1',
      source: 'scan',
      fileName: 'receipt.jpg',
      subject: 'Store receipt',
      sender: 'camera-scan',
      status: 'parsed',
      totalDebit: null,
      totalCredit: null,
      createdAt: '2026-03-27T00:00:00Z',
      statementDateFrom: null,
      statementDateTo: null,
      bankName: 'receipt',
      fileType: 'receipt',
      currency: 'KZT',
      receivedAt: '2026-03-27T00:00:00Z',
      parsedData: {
        amount: 90.32,
        currency: 'KZT',
        vendor: 'Walmart',
        date: '2026-03-27',
      },
    };

    act(() => {
      root.render(
        <StatementsListItem
          statement={statement}
          viewLabel="View"
          isReceipt
          isProcessing={false}
          merchantLabel="Walmart"
          amountLabel="90.32KZT"
          dateLabel="03/27/2026"
          onView={() => undefined}
          onIconClick={() => undefined}
          onToggleSelect={() => undefined}
          typeLabel="Receipt"
        />,
      );
    });

    expect(documentTypeIconSpy).toHaveBeenCalled();
    expect(documentTypeIconSpy.mock.calls.every(([props]) => props.source === 'receipt')).toBe(
      true,
    );

    const previewTrigger = container.querySelector(
      '[data-testid="statement-thumbnail-trigger-receipt-local-1"]',
    ) as HTMLButtonElement | null;
    expect(previewTrigger).toBeTruthy();

    await act(async () => {
      previewTrigger?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      await Promise.resolve();
    });

    expect(pdfThumbnailSpy).toHaveBeenCalled();
    expect(pdfThumbnailSpy.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({
        fileId: 'receipt-local-1',
        source: 'receipt',
      }),
    );
  });

  it('renders hover preview in portal without clipping', async () => {
    const root = mount();

    const statement: Statement = {
      id: 'statement-hover-preview',
      source: 'statement',
      fileName: 'Preview.pdf',
      status: 'parsed',
      totalDebit: 1200,
      totalCredit: 0,
      createdAt: '2026-02-01T00:00:00Z',
      statementDateFrom: '2026-01-01',
      statementDateTo: '2026-01-31',
      bankName: 'kaspi',
      fileType: 'pdf',
      currency: 'KZT',
    };

    act(() => {
      root.render(
        <StatementsListItem
          statement={statement}
          viewLabel="View"
          isReceipt={false}
          isProcessing={false}
          merchantLabel="Kaspi"
          amountLabel="1,200 KZT"
          dateLabel="01/31/2026"
          onView={() => undefined}
          onIconClick={() => undefined}
          onToggleSelect={() => undefined}
          typeLabel="PDF"
        />,
      );
    });

    const previewTrigger = container.querySelector(
      '[data-testid="statement-thumbnail-trigger-statement-hover-preview"]',
    ) as HTMLButtonElement | null;
    expect(previewTrigger).toBeTruthy();

    await act(async () => {
      previewTrigger?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      await Promise.resolve();
    });

    expect(document.body.querySelector('[data-testid="statement-hover-preview"]')).toBeTruthy();
  });

  it('dismisses hover preview when the list scrolls', async () => {
    const root = mount();

    const statement: Statement = {
      id: 'statement-hover-scroll',
      source: 'statement',
      fileName: 'Preview.pdf',
      status: 'parsed',
      totalDebit: 1200,
      totalCredit: 0,
      createdAt: '2026-02-01T00:00:00Z',
      statementDateFrom: '2026-01-01',
      statementDateTo: '2026-01-31',
      bankName: 'kaspi',
      fileType: 'pdf',
      currency: 'KZT',
    };

    act(() => {
      root.render(
        <StatementsListItem
          statement={statement}
          viewLabel="View"
          isReceipt={false}
          isProcessing={false}
          merchantLabel="Kaspi"
          amountLabel="1,200 KZT"
          dateLabel="01/31/2026"
          onView={() => undefined}
          onIconClick={() => undefined}
          onToggleSelect={() => undefined}
          typeLabel="PDF"
        />,
      );
    });

    const previewTrigger = container.querySelector(
      '[data-testid="statement-thumbnail-trigger-statement-hover-scroll"]',
    ) as HTMLButtonElement | null;
    expect(previewTrigger).toBeTruthy();

    await act(async () => {
      previewTrigger?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      await Promise.resolve();
    });

    expect(document.body.querySelector('[data-testid="statement-hover-preview"]')).toBeTruthy();

    await act(async () => {
      window.dispatchEvent(new Event('scroll'));
      await Promise.resolve();
    });

    expect(document.body.querySelector('[data-testid="statement-hover-preview"]')).toBeNull();
  });

  it('opens from the unified column row overlay', () => {
    const root = mount();
    const onView = vi.fn();

    const statement: Statement = {
      id: 'statement-compact',
      source: 'statement',
      fileName: 'Receipt.pdf',
      status: 'parsed',
      totalDebit: 1200,
      totalCredit: 0,
      createdAt: '2026-02-01T00:00:00Z',
      statementDateFrom: '2026-01-01',
      statementDateTo: '2026-01-31',
      bankName: 'kaspi',
      fileType: 'pdf',
      currency: 'KZT',
    };

    act(() => {
      root.render(
        <StatementsListItem
          statement={statement}
          viewLabel="View"
          isReceipt={false}
          isProcessing={false}
          merchantLabel="Kaspi"
          amountLabel="1,200 KZT"
          dateLabel="01/31/2026"
          onView={onView}
          onIconClick={() => undefined}
          onToggleSelect={() => undefined}
          typeLabel="PDF"
        />,
      );
    });

    const rowContainer = container.querySelector(
      '[data-testid="statement-item-desktop-statement-compact"]',
    ) as HTMLDivElement | null;
    expect(rowContainer).toBeTruthy();
    expect(rowContainer?.textContent).toContain('Kaspi');
    expect(rowContainer?.textContent).toContain('1,200 KZT');
    expect(rowContainer?.textContent).toContain('01/31/2026');

    act(() => {
      rowContainer?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(onView).toHaveBeenCalledTimes(1);

    const overlayButton = container.querySelector(
      '.seneca-stmt-list-item__desktop-overlay',
    ) as HTMLButtonElement | null;
    expect(overlayButton).toBeTruthy();

    act(() => {
      overlayButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(onView).toHaveBeenCalledTimes(2);
  });

  it('renders payments icon for manual expense type', () => {
    const root = mount();

    const statement: Statement = {
      id: 'manual-1',
      source: 'statement',
      fileName: 'manual-expense.csv',
      status: 'completed',
      totalDebit: 222,
      totalCredit: 0,
      createdAt: '2026-02-20T00:00:00Z',
      statementDateFrom: '2026-02-20',
      statementDateTo: '2026-02-20',
      bankName: 'other',
      fileType: 'file',
      currency: 'KZT',
    };

    act(() => {
      root.render(
        <StatementsListItem
          statement={statement}
          viewLabel="View"
          isReceipt={false}
          isProcessing={false}
          isManualExpense
          merchantLabel="adad"
          amountLabel="222KZT"
          dateLabel="02/20/2026"
          onView={() => undefined}
          onIconClick={() => undefined}
          onToggleSelect={() => undefined}
          typeLabel="FILE"
        />,
      );
    });

    const paymentsIcon = container.querySelector(
      '[data-testid="manual-expense-type-icon"]',
    ) as SVGElement | null;

    expect(paymentsIcon).toBeTruthy();
    expect(container.textContent).not.toContain('FILE');
  });

  it('names a receipt-scan statement by type beside the date, with no extra icon', () => {
    const root = mount();

    const statement: Statement = {
      id: 'receipt-scan-1',
      source: 'scan',
      fileName: 'receipt.jpg',
      status: 'completed',
      totalDebit: 90.32,
      totalCredit: 0,
      createdAt: '2026-03-27T00:00:00Z',
      statementDateFrom: '2026-03-27',
      statementDateTo: '2026-03-27',
      bankName: 'other',
      fileType: 'image',
      currency: 'KZT',
      parsingDetails: {
        detectedBy: 'receipt-scan',
        importPreview: {
          source: 'receipt-scan',
          merchant: 'Walmart',
        },
      },
    } as Statement & {
      parsingDetails: {
        detectedBy: string;
        importPreview: { source: string; merchant: string };
      };
    };

    act(() => {
      root.render(
        <StatementsListItem
          statement={statement as StatementsListItemProps['statement']}
          viewLabel="View"
          isReceipt={false}
          isProcessing={false}
          merchantLabel="Walmart"
          amountLabel="90.32KZT"
          dateLabel="03/27/2026"
          onView={() => undefined}
          onIconClick={() => undefined}
          onToggleSelect={() => undefined}
          typeLabel="IMAGE"
        />,
      );
    });

    expect(container.querySelector('[data-testid="receipt-statement-type-icon"]')).toBeNull();
    expect(container.textContent).toContain('03/27/2026 · IMAGE');
    expect(
      container.querySelector('[data-testid="statement-thumbnail-trigger-receipt-scan-1"]'),
    ).toBeTruthy();
  });

  it('badges a needs_review statement distinctly from a completed one', () => {
    const root = mount();

    const statement: Statement = {
      id: 'statement-needs-review',
      source: 'statement',
      fileName: 'Unreconciled.pdf',
      status: 'needs_review',
      totalDebit: 100,
      totalCredit: 0,
      createdAt: '2026-02-01T00:00:00Z',
      statementDateFrom: '2026-01-01',
      statementDateTo: '2026-01-31',
      bankName: 'kaspi',
      fileType: 'pdf',
      currency: 'KZT',
    };

    act(() => {
      root.render(
        <StatementsListItem
          statement={statement}
          viewLabel="View"
          isReceipt={false}
          isProcessing={false}
          merchantLabel="Kaspi"
          amountLabel="100 KZT"
          dateLabel="01/31/2026"
          onView={() => undefined}
          onIconClick={() => undefined}
          onToggleSelect={() => undefined}
          typeLabel="PDF"
        />,
      );
    });

    expect(container.querySelector('.seneca-stmt-badge--review')).toBeTruthy();
    // Must not read as done: the statement is excluded from analytics until confirmed.
    expect(container.querySelector('.seneca-stmt-badge--completed')).toBeNull();
    expect(container.textContent).toContain('Needs review');
  });

  it('leaves the colour of a failed row to the stylesheet, which knows the theme', () => {
    const root = mount();
    act(() => {
      root.render(
        <StatementsListItem
          statement={{
            id: 'failed-1',
            fileName: 'statement.pdf',
            status: 'error',
            createdAt: '2026-02-01T00:00:00Z',
            bankName: 'other',
            fileType: 'pdf',
          }}
          viewLabel="View"
          isReceipt={false}
          isProcessing={false}
          merchantLabel="Example Bank"
          amountLabel="0EUR"
          dateLabel="2/1/2026"
          onView={() => undefined}
          onIconClick={() => undefined}
        />,
      );
    });

    const row = container.querySelector<HTMLElement>('.seneca-stmt-list-item--error');
    expect(row).not.toBeNull();
    expect(row?.style.backgroundColor).toBe('');
    expect(row?.style.borderColor).toBe('');
  });

  it('does not call onView when view is disabled', () => {
    const root = mount();
    const onView = vi.fn();

    const statement: Statement = {
      id: 'statement-disabled-view',
      source: 'statement',
      fileName: 'Processing.pdf',
      status: 'processing',
      totalDebit: 0,
      totalCredit: 0,
      createdAt: '2026-02-01T00:00:00Z',
      statementDateFrom: '2026-01-01',
      statementDateTo: '2026-01-31',
      bankName: 'kaspi',
      fileType: 'pdf',
      currency: 'KZT',
    };

    act(() => {
      root.render(
        <StatementsListItem
          statement={statement}
          viewLabel="View"
          isReceipt={false}
          isProcessing
          merchantLabel="Kaspi"
          amountLabel="0 KZT"
          dateLabel="01/31/2026"
          onView={onView}
          onIconClick={() => undefined}
          onToggleSelect={() => undefined}
          typeLabel="PDF"
          viewDisabled
        />,
      );
    });

    const overlayButton = container.querySelector(
      '.seneca-stmt-list-item__desktop-overlay',
    ) as HTMLButtonElement | null;
    expect(overlayButton).toBeTruthy();

    act(() => {
      overlayButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const desktopViewButton = container.querySelector(
      '[data-testid="statement-view-icon"]',
    ) as HTMLButtonElement | null;
    expect(desktopViewButton).toBeTruthy();

    act(() => {
      desktopViewButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(onView).not.toHaveBeenCalled();
  });

  it('renders amount loader instead of zero while statement parsing is in progress', () => {
    const root = mount();

    const statement: Statement = {
      id: 'statement-loading-amount',
      source: 'statement',
      fileName: 'Scanning.pdf',
      status: 'uploaded',
      totalDebit: 0,
      totalCredit: 0,
      createdAt: '2026-02-01T00:00:00Z',
      statementDateFrom: '2026-01-01',
      statementDateTo: '2026-01-31',
      bankName: 'kaspi',
      fileType: 'pdf',
      currency: 'KZT',
    };

    act(() => {
      root.render(
        <StatementsListItem
          statement={statement}
          viewLabel="View"
          isReceipt={false}
          isProcessing={false}
          merchantLabel="Scanning..."
          amountLabel="0 KZT"
          dateLabel="01/31/2026"
          onView={() => undefined}
          onIconClick={() => undefined}
          onToggleSelect={() => undefined}
          typeLabel="PDF"
          viewDisabled
        />,
      );
    });

    expect(container.textContent).not.toContain('0 KZT');
    // One loader in the column layout, one in the phone layout.
    expect(container.querySelectorAll('[aria-label="Loading"]')).toHaveLength(2);
  });

  it('sets the currency apart from the figure', () => {
    const root = mount();

    const statement: Statement = {
      id: 'statement-dark-amount',
      source: 'statement',
      fileName: 'Readable.pdf',
      status: 'completed',
      totalDebit: 702799.13,
      totalCredit: 0,
      createdAt: '2026-02-01T00:00:00Z',
      statementDateFrom: '2026-01-01',
      statementDateTo: '2026-01-31',
      bankName: 'kaspi',
      fileType: 'pdf',
      currency: 'KZT',
    };

    act(() => {
      root.render(
        <StatementsListItem
          statement={statement}
          viewLabel="View"
          isReceipt={false}
          isProcessing={false}
          merchantLabel="Kaspi"
          amountLabel="702,799.13KZT"
          dateLabel="01/31/2026"
          onView={() => undefined}
          onIconClick={() => undefined}
          onToggleSelect={() => undefined}
          typeLabel="PDF"
        />,
      );
    });

    const desktop = container.querySelector(
      '[data-testid="statement-item-desktop-statement-dark-amount"]',
    ) as HTMLElement;
    const amount = desktop.querySelector('.seneca-stmt-list-item__amount');
    expect(amount?.textContent).toBe('702,799.13 KZT');
    expect(amount?.querySelector('.seneca-stmt-list-item__currency')?.textContent?.trim()).toBe(
      'KZT',
    );
  });

  it('marks the amount for privacy mode on desktop and on the phone', () => {
    const root = mount();

    const statement: Statement = {
      id: 'statement-private-amount',
      source: 'statement',
      fileName: 'Private.pdf',
      status: 'completed',
      totalDebit: 1200,
      totalCredit: 0,
      createdAt: '2026-02-01T00:00:00Z',
      bankName: 'kaspi',
      fileType: 'pdf',
      currency: 'KZT',
    };

    act(() => {
      root.render(
        <StatementsListItem
          statement={statement}
          viewLabel="View"
          isReceipt={false}
          isProcessing={false}
          merchantLabel="Kaspi"
          amountLabel="1,200 KZT"
          dateLabel="01/31/2026"
          onView={() => undefined}
          onIconClick={() => undefined}
          onToggleSelect={() => undefined}
          typeLabel="PDF"
        />,
      );
    });

    const amounts = container.querySelectorAll('.seneca-private');
    expect(container.querySelector('.seneca-stmt-list-item__amount')).toHaveClass('seneca-private');
    expect(container.querySelector('.seneca-stmt-list-item__mobile-amount')).toHaveClass(
      'seneca-private',
    );
    // Only the figure: the merchant and the date stay readable.
    expect(Array.from(amounts, node => node.textContent?.replace(/\s+/g, ''))).toEqual([
      '1,200KZT',
      '1,200KZT',
    ]);
  });

  it('marks a duplicate with a caption, a line on the left and a Review link', () => {
    const root = mount();

    const statement: Statement = {
      id: 'duplicate-1',
      source: 'statement',
      fileName: 'Duplicate.pdf',
      status: 'completed',
      totalDebit: 1200,
      totalCredit: 0,
      createdAt: '2026-02-01T00:00:00Z',
      statementDateFrom: '2026-01-01',
      statementDateTo: '2026-01-31',
      bankName: 'kaspi',
      fileType: 'pdf',
      currency: 'KZT',
    };

    act(() => {
      root.render(
        <StatementsListItem
          statement={statement}
          viewLabel="View"
          duplicateActionLabel="Review"
          isReceipt={false}
          isProcessing={false}
          merchantLabel="Kaspi"
          amountLabel="1,200 KZT"
          dateLabel="01/31/2026"
          isPossibleDuplicate
          duplicateRole="primary"
          duplicatePosition={1}
          duplicateGroupSize={2}
          duplicateReason="Same amount + same date + same merchant"
          onView={() => undefined}
          onIconClick={() => undefined}
          onToggleSelect={() => undefined}
          typeLabel="PDF"
        />,
      );
    });

    expect(
      container.querySelector('[data-testid="statement-duplicate-caption"]')?.textContent,
    ).toContain('Possible duplicate · 1 of 2');
    expect(container.textContent).not.toContain('PRIMARY');
    const review = container.querySelector('[data-testid="statement-view-icon"]');
    expect(review?.textContent).toBe('Review');
    expect(review?.className).toContain('seneca-stmt-list-item__view-btn--link');
    const duplicateRow = container.querySelector('.seneca-stmt-list-item') as HTMLElement | null;
    expect(duplicateRow?.style.boxShadow).toBe('');
    // A lone duplicate both starts and ends its group's line.
    const accent = container.querySelector('.seneca-stmt-list-item__accent');
    expect(accent?.className).toContain('seneca-stmt-list-item__accent--start');
    expect(accent?.className).toContain('seneca-stmt-list-item__accent--end');
  });

  it('runs the duplicate line through the middle of a group', () => {
    const root = mount();
    const statement: Statement = {
      id: 'duplicate-2',
      source: 'statement',
      fileName: 'Invoice.pdf',
      status: 'completed',
      totalDebit: 14.63,
      totalCredit: 0,
      createdAt: '2026-10-09T00:00:00Z',
      statementDateFrom: '2026-10-09',
      statementDateTo: '2026-10-09',
      bankName: 'other',
      fileType: 'pdf',
      currency: 'USD',
    };
    act(() => {
      root.render(
        <StatementsListItem
          statement={statement}
          viewLabel="View"
          isReceipt={false}
          isProcessing={false}
          merchantLabel="Railway"
          amountLabel="14.63 USD"
          dateLabel="10/09/2026"
          isPossibleDuplicate
          duplicateRole="suspected"
          duplicateGroupStart={false}
          duplicateGroupEnd={false}
          onView={() => undefined}
          onIconClick={() => undefined}
          onToggleSelect={() => undefined}
          typeLabel="PDF"
        />,
      );
    });

    expect(container.querySelector('.seneca-stmt-list-item__accent')?.className).toBe(
      'seneca-stmt-list-item__accent',
    );
  });

  it('honors desktop column visibility and keeps hidden action rows clickable', () => {
    const root = mount();
    const onView = vi.fn();

    const statement: Statement = {
      id: 'column-hidden-action',
      source: 'statement',
      fileName: 'Configurable.pdf',
      status: 'completed',
      totalDebit: 1200,
      totalCredit: 0,
      createdAt: '2026-02-01T00:00:00Z',
      statementDateFrom: '2026-01-01',
      statementDateTo: '2026-01-31',
      bankName: 'kaspi',
      fileType: 'pdf',
      currency: 'KZT',
    };

    act(() => {
      root.render(
        <StatementsListItem
          statement={statement}
          viewLabel="View"
          isReceipt={false}
          isProcessing={false}
          merchantLabel="Kaspi"
          amountLabel="1,200 KZT"
          dateLabel="01/31/2026"
          onView={onView}
          onIconClick={() => undefined}
          onToggleSelect={() => undefined}
          columns={[
            { id: 'merchant', label: 'Merchant', visible: true, order: 0 },
            { id: 'amount', label: 'Amount', visible: false, order: 1 },
            { id: 'action', label: 'Action', visible: false, order: 2 },
          ]}
        />,
      );
    });

    const desktopContainer = container.querySelector(
      '[data-testid="statement-item-desktop-column-hidden-action"]',
    ) as HTMLDivElement | null;
    expect(desktopContainer?.textContent).toContain('Kaspi');
    expect(desktopContainer?.textContent).not.toContain('1,200 KZT');
    expect(desktopContainer?.querySelector('[data-testid="statement-view-icon"]')).toBeNull();

    const desktopOverlay = container.querySelector(
      '.seneca-stmt-list-item__desktop-overlay',
    ) as HTMLButtonElement | null;
    expect(desktopOverlay).toBeTruthy();

    act(() => {
      desktopOverlay?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(onView).toHaveBeenCalledTimes(1);
  });

  it('renders optional summary columns with fallbacks from statement data', () => {
    const root = mount();

    const statement = {
      id: 'column-optional-values',
      source: 'statement',
      fileName: 'Summary.pdf',
      status: 'completed',
      totalDebit: 1200,
      totalCredit: 0,
      createdAt: '2026-02-01T00:00:00Z',
      statementDateFrom: '2026-01-01',
      statementDateTo: '2026-01-31',
      bankName: 'kaspi',
      fileType: 'pdf',
      currency: 'USD',
      category: { id: 'cat-1', name: 'Software' },
      tags: [{ id: 'tag-1', name: 'SaaS' }],
      transactionSummary: {
        description: 'Cloud subscription',
        exchangeRate: '4.5500',
        exchangeRateMixed: false,
        cardLabel: 'Corporate card',
      },
    } as StatementsListItemProps['statement'];

    act(() => {
      root.render(
        <StatementsListItem
          statement={statement}
          viewLabel="View"
          isReceipt={false}
          isProcessing={false}
          merchantLabel="Kaspi"
          amountLabel="1,200 KZT"
          dateLabel="01/31/2026"
          onView={() => undefined}
          onIconClick={() => undefined}
          onToggleSelect={() => undefined}
          currentExchangeRateLabels={{ 'USD:KZT': '1 USD = 512.34 KZT' }}
          workspaceCurrency="KZT"
          columns={[
            { id: 'category', label: 'Category', visible: true, order: 0 },
            { id: 'tag', label: 'Tag', visible: true, order: 1 },
            { id: 'description', label: 'Description', visible: true, order: 2 },
            { id: 'exchangeRate', label: 'Exchange rate', visible: true, order: 3 },
            { id: 'card', label: 'Card', visible: true, order: 4 },
          ]}
        />,
      );
    });

    const desktopContainer = container.querySelector(
      '[data-testid="statement-item-desktop-column-optional-values"]',
    ) as HTMLDivElement | null;
    expect(desktopContainer?.textContent).toContain('Software');
    expect(desktopContainer?.textContent).toContain('SaaS');
    expect(desktopContainer?.querySelector('[data-icon="tag"]')).not.toBeNull();
    // Like the category, the tag opens its row of the By tag report on the statement's month.
    expect(
      desktopContainer?.querySelector('a[href="/reports?tab=cash-flow&month=2026-01&focus=tag%3Asaas"]')
        ?.textContent,
    ).toBe('SaaS');
    expect(desktopContainer?.textContent).toContain('Cloud subscription');
    expect(desktopContainer?.textContent).toContain('1 USD = 512.34 KZT');
    expect(desktopContainer?.textContent).toContain('Corporate card');
  });

  it('uses the current USD exchange rate for non-USD statement rows', () => {
    const root = mount();

    const statement = {
      id: 'column-usd-rate',
      source: 'statement',
      fileName: 'Summary.pdf',
      status: 'completed',
      totalDebit: 1200,
      totalCredit: 0,
      createdAt: '2026-02-01T00:00:00Z',
      statementDateFrom: '2026-01-01',
      statementDateTo: '2026-01-31',
      bankName: 'kaspi',
      fileType: 'pdf',
      currency: 'KZT',
    } as StatementsListItemProps['statement'];

    act(() => {
      root.render(
        <StatementsListItem
          statement={statement}
          viewLabel="View"
          isReceipt={false}
          isProcessing={false}
          merchantLabel="Kaspi"
          amountLabel="1,200 KZT"
          dateLabel="01/31/2026"
          onView={() => undefined}
          onIconClick={() => undefined}
          onToggleSelect={() => undefined}
          currentExchangeRateLabels={{ 'USD:KZT': '1 USD = 512.34 KZT' }}
          workspaceCurrency="KZT"
          columns={[{ id: 'exchangeRate', label: 'Exchange rate', visible: true, order: 0 }]}
        />,
      );
    });

    const desktopContainer = container.querySelector(
      '[data-testid="statement-item-desktop-column-usd-rate"]',
    ) as HTMLDivElement | null;
    expect(desktopContainer?.textContent).toContain('1 USD = 512.34 KZT');
  });

  it('falls back to the default target currency when workspace currency is missing', () => {
    const root = mount();
    // Цель без валюты воркспейса — FALLBACK_CURRENCY (USD или NEXT_PUBLIC_DEFAULT_CURRENCY).
    const fallbackRateLabel = `1 KZT = 0.002 ${FALLBACK_CURRENCY}`;

    const statement = {
      id: 'column-usd-rate-default-currency',
      source: 'statement',
      fileName: 'Summary.pdf',
      status: 'completed',
      totalDebit: 1200,
      totalCredit: 0,
      createdAt: '2026-02-01T00:00:00Z',
      bankName: 'kaspi',
      fileType: 'pdf',
      currency: 'KZT',
    } as StatementsListItemProps['statement'];

    act(() => {
      root.render(
        <StatementsListItem
          statement={statement}
          viewLabel="View"
          isReceipt={false}
          isProcessing={false}
          merchantLabel="Kaspi"
          amountLabel="1,200 KZT"
          dateLabel="01/31/2026"
          onView={() => undefined}
          onIconClick={() => undefined}
          onToggleSelect={() => undefined}
          currentExchangeRateLabels={{ [`KZT:${FALLBACK_CURRENCY}`]: fallbackRateLabel }}
          workspaceCurrency={null}
          columns={[{ id: 'exchangeRate', label: 'Exchange rate', visible: true, order: 0 }]}
        />,
      );
    });

    const desktopContainer = container.querySelector(
      '[data-testid="statement-item-desktop-column-usd-rate-default-currency"]',
    ) as HTMLDivElement | null;
    expect(desktopContainer?.textContent).toContain(fallbackRateLabel);
  });

  it('normalizes NIS workspace currency to ILS for current exchange rates', () => {
    const root = mount();

    const statement = {
      id: 'column-usd-rate-nis-currency',
      source: 'statement',
      fileName: 'Summary.pdf',
      status: 'completed',
      totalDebit: 1200,
      totalCredit: 0,
      createdAt: '2026-02-01T00:00:00Z',
      bankName: 'hapoalim',
      fileType: 'pdf',
      currency: 'ILS',
    } as StatementsListItemProps['statement'];

    act(() => {
      root.render(
        <StatementsListItem
          statement={statement}
          viewLabel="View"
          isReceipt={false}
          isProcessing={false}
          merchantLabel="Hapoalim"
          amountLabel="1,200 ILS"
          dateLabel="01/31/2026"
          onView={() => undefined}
          onIconClick={() => undefined}
          onToggleSelect={() => undefined}
          currentExchangeRateLabels={{ 'USD:ILS': '1 USD = 3.72 ILS' }}
          workspaceCurrency="NIS"
          columns={[{ id: 'exchangeRate', label: 'Exchange rate', visible: true, order: 0 }]}
        />,
      );
    });

    const desktopContainer = container.querySelector(
      '[data-testid="statement-item-desktop-column-usd-rate-nis-currency"]',
    ) as HTMLDivElement | null;
    expect(desktopContainer?.textContent).toContain('1 USD = 3.72 ILS');
  });

  it('says a one-purchase document has no category yet, and a statement how many rows wait', () => {
    const renderCategory = (
      statement: Partial<StatementsListItemProps['statement']>,
      props: Partial<StatementsListItemProps> = {},
    ): HTMLElement | null => {
      const root = mount();
      act(() => {
        root.render(
          <StatementsListItem
            statement={
              {
                id: 'no-category',
                source: 'scan',
                fileName: 'scan.jpg',
                status: 'completed',
                createdAt: '2026-02-05T00:00:00Z',
                bankName: 'other',
                fileType: 'image',
                ...statement,
              } as StatementsListItemProps['statement']
            }
            viewLabel="View"
            isReceipt
            isProcessing={false}
            merchantLabel="Lidl"
            amountLabel="9.99 EUR"
            dateLabel="02/05/2026"
            onView={() => undefined}
            onIconClick={() => undefined}
            columns={[{ id: 'category', label: 'Category', visible: true, order: 0 }]}
            {...props}
          />,
        );
      });
      const cell = container.querySelector(
        '[data-testid="statement-column-no-category-category"]',
      ) as HTMLElement | null;
      const snapshot = cell?.cloneNode(true) as HTMLElement | null;
      act(() => root.unmount());
      return snapshot;
    };

    // A scan with nothing picked, and one still in the Uncategorized fallback.
    expect(renderCategory({})?.querySelector('[data-testid="no-category-badge"]')).toBeTruthy();
    expect(
      renderCategory({ category: { id: 'u', name: 'Uncategorized' } })?.querySelector(
        '[data-testid="no-category-badge"]',
      ),
    ).toBeTruthy();
    // A bank statement has no category of its own; its rows do.
    const onToggleExpand = vi.fn();
    const waiting = renderCategory(
      { source: 'statement', fileType: 'pdf', transactionSummary: { uncategorizedCount: 7 } },
      { isReceipt: false, transactionCount: 24, onToggleExpand },
    );
    expect(waiting?.querySelector('[data-testid="no-category-badge"]')).toBeNull();
    expect(waiting?.textContent).toBe('7 uncategorized');
    const done = renderCategory(
      { source: 'statement', fileType: 'pdf', transactionSummary: { uncategorizedCount: 0 } },
      { isReceipt: false, transactionCount: 24 },
    );
    expect(done?.textContent).toBe('All categorized');
  });

  it('opens a statement\'s rows from its uncategorized count without opening the document', () => {
    const root = mount();
    const onView = vi.fn();
    const onToggleExpand = vi.fn();
    act(() => {
      root.render(
        <StatementsListItem
          statement={
            {
              id: 'rows-waiting',
              source: 'statement',
              fileName: 'statement.pdf',
              status: 'completed',
              createdAt: '2026-02-05T00:00:00Z',
              bankName: 'other',
              fileType: 'pdf',
              transactionSummary: { uncategorizedCount: 3 },
            } as StatementsListItemProps['statement']
          }
          viewLabel="View"
          isReceipt={false}
          isProcessing={false}
          merchantLabel="Example Bank"
          amountLabel="120.00 USD"
          dateLabel="02/05/2026"
          transactionCount={12}
          onView={onView}
          onIconClick={() => undefined}
          onToggleExpand={onToggleExpand}
          columns={[{ id: 'category', label: 'Category', visible: true, order: 0 }]}
        />,
      );
    });
    act(() => {
      (
        container.querySelector('[data-testid="statement-rows-uncategorized"]') as HTMLElement
      ).click();
    });
    expect(onToggleExpand).toHaveBeenCalledTimes(1);
    expect(onView).not.toHaveBeenCalled();
    act(() => root.unmount());
  });

  it('opens the category drawer from "Add category" without opening the document', () => {
    const root = mount();
    const onView = vi.fn();
    const onAddCategory = vi.fn();
    act(() => {
      root.render(
        <StatementsListItem
          statement={
            {
              id: 'add-category',
              source: 'scan',
              fileName: 'scan.jpg',
              status: 'completed',
              createdAt: '2026-02-05T00:00:00Z',
              bankName: 'other',
              fileType: 'image',
            } as StatementsListItemProps['statement']
          }
          viewLabel="View"
          isReceipt
          isProcessing={false}
          merchantLabel="Lidl"
          amountLabel="9.99 EUR"
          dateLabel="02/05/2026"
          onView={onView}
          onIconClick={() => undefined}
          onAddCategory={onAddCategory}
          columns={[{ id: 'category', label: 'Category', visible: true, order: 0 }]}
        />,
      );
    });

    const slot = container.querySelector('[data-testid="no-category-badge"]') as HTMLElement;
    expect(slot.tagName).toBe('BUTTON');
    act(() => slot.click());
    expect(onAddCategory).toHaveBeenCalledTimes(1);
    expect(onView).not.toHaveBeenCalled();
    act(() => root.unmount());
  });

  it('links the category chip to that category on the Top categories leaderboard', () => {
    const root = mount();

    const statement = {
      id: 'column-category-link',
      source: 'statement',
      fileName: 'Summary.pdf',
      status: 'completed',
      totalDebit: 1200,
      totalCredit: 0,
      createdAt: '2026-02-05T00:00:00Z',
      statementDateTo: '2026-03-18T00:00:00Z',
      bankName: 'kaspi',
      fileType: 'pdf',
      currency: 'KZT',
      category: { id: 'cat-1', name: 'Meals and entertainment', color: '#b45309', icon: null },
    } as StatementsListItemProps['statement'];

    act(() => {
      root.render(
        <StatementsListItem
          statement={statement}
          viewLabel="View"
          isReceipt={false}
          isProcessing={false}
          merchantLabel="Kaspi"
          amountLabel="1,200 KZT"
          dateLabel="03/18/2026"
          onView={() => undefined}
          onIconClick={() => undefined}
          onToggleSelect={() => undefined}
          columns={[{ id: 'category', label: 'Category', visible: true, order: 0 }]}
        />,
      );
    });

    const link = container.querySelector('a.seneca-stmt-category-link') as HTMLAnchorElement | null;
    // The statement's own month, so the leaderboard opens where the row is.
    expect(link?.getAttribute('href')).toBe(
      '/reports?tab=cash-flow&month=2026-03&focus=category%3Ameals+and+entertainment',
    );
    expect(link?.textContent).toContain('Meals and entertainment');
  });

  it('treats a category chip click as a row click until the chip lights up', () => {
    const root = mount();
    const onView = vi.fn();

    const statement = {
      id: 'column-category-link-click',
      source: 'statement',
      fileName: 'Summary.pdf',
      status: 'completed',
      totalDebit: 1200,
      totalCredit: 0,
      createdAt: '2026-02-05T00:00:00Z',
      bankName: 'kaspi',
      fileType: 'pdf',
      currency: 'KZT',
      category: { id: 'cat-1', name: 'Travel', color: null, icon: null },
    } as StatementsListItemProps['statement'];

    act(() => {
      root.render(
        <StatementsListItem
          statement={statement}
          viewLabel="View"
          isReceipt={false}
          isProcessing={false}
          merchantLabel="Kaspi"
          amountLabel="1,200 KZT"
          dateLabel="02/05/2026"
          onView={onView}
          onIconClick={() => undefined}
          onToggleSelect={() => undefined}
          columns={[{ id: 'category', label: 'Category', visible: true, order: 0 }]}
        />,
      );
    });

    const link = container.querySelector('a.seneca-stmt-category-link') as HTMLAnchorElement | null;
    // jsdom would try to follow the href and log "navigation not implemented".
    container.addEventListener('click', event => event.preventDefault(), true);

    // Not lit: the chip is still part of the row.
    const beforeDwell = new MouseEvent('click', { bubbles: true, cancelable: true });
    act(() => {
      link?.dispatchEvent(beforeDwell);
    });
    expect(onView).toHaveBeenCalledTimes(1);
    expect(beforeDwell.defaultPrevented).toBe(true);

    // Focus lights it without the dwell; now the click belongs to the link.
    act(() => {
      link?.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    });
    expect(link?.className).toContain('seneca-stmt-category-link--lit');

    act(() => {
      link?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    expect(onView).toHaveBeenCalledTimes(1);
  });

  it('gives each tag its own link that acts as a row click until it lights up', () => {
    const root = createRoot(container);
    const onView = vi.fn();
    const statement = {
      id: 'column-tag-link-click',
      source: 'statement',
      fileName: 'Summary.pdf',
      status: 'completed',
      totalDebit: 1200,
      totalCredit: 0,
      createdAt: '2026-02-05T00:00:00Z',
      bankName: 'kaspi',
      fileType: 'pdf',
      currency: 'KZT',
      tags: [
        { id: 'tag-1', name: 'Team Trip', color: null },
        { id: 'tag-2', name: 'Office Move', color: null },
      ],
    } as StatementsListItemProps['statement'];

    act(() => {
      root.render(
        <StatementsListItem
          statement={statement}
          viewLabel="View"
          isReceipt={false}
          isProcessing={false}
          merchantLabel="Kaspi"
          amountLabel="1,200 KZT"
          dateLabel="02/05/2026"
          onView={onView}
          onIconClick={() => undefined}
          onToggleSelect={() => undefined}
          columns={[{ id: 'tag', label: 'Tag', visible: true, order: 0 }]}
        />,
      );
    });

    const links = Array.from(container.querySelectorAll<HTMLAnchorElement>('a.seneca-stmt-tag-link'));
    expect(links.map(link => link.getAttribute('href'))).toEqual([
      '/reports?tab=cash-flow&month=2026-02&focus=tag%3Ateam+trip',
      '/reports?tab=cash-flow&month=2026-02&focus=tag%3Aoffice+move',
    ]);
    container.addEventListener('click', event => event.preventDefault(), true);

    const beforeDwell = new MouseEvent('click', { bubbles: true, cancelable: true });
    act(() => {
      links[1].dispatchEvent(beforeDwell);
    });
    expect(onView).toHaveBeenCalledTimes(1);
    expect(beforeDwell.defaultPrevented).toBe(true);

    act(() => {
      links[1].dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    });
    expect(links[1].className).toContain('seneca-stmt-category-link--lit');
    expect(links[0].className).not.toContain('seneca-stmt-category-link--lit');

    act(() => {
      links[1].dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    expect(onView).toHaveBeenCalledTimes(1);
  });

  it('opens a multi-row statement under its line instead of opening the statement', () => {
    const root = mount();
    const onView = vi.fn();
    const onToggleExpand = vi.fn();
    const statement: Statement = {
      id: 'statement-rows',
      source: 'statement',
      fileName: 'september.pdf',
      status: 'completed',
      totalDebit: 300,
      totalCredit: 0,
      createdAt: '2026-09-30T00:00:00Z',
      bankName: 'kaspi',
      fileType: 'pdf',
    };
    const render = (count: number, expanded: boolean): void =>
      act(() => {
        root.render(
          <StatementsListItem
            statement={statement}
            viewLabel="View"
            isReceipt={false}
            isProcessing={false}
            merchantLabel="Kaspi"
            amountLabel="300 KZT"
            dateLabel="09/30/2026"
            onView={onView}
            onIconClick={() => undefined}
            transactionCount={count}
            expanded={expanded}
            onToggleExpand={onToggleExpand}
          />,
        );
      });

    render(1, false);
    expect(container.querySelector('.seneca-stmt-list-item__rows-toggle')).toBeNull();

    render(3, false);
    const toggle = container.querySelector(
      '[data-testid="statement-item-desktop-statement-rows"] .seneca-stmt-list-item__rows-toggle',
    ) as HTMLButtonElement | null;
    expect(toggle?.textContent).toContain('3');
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');

    act(() => {
      toggle?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onToggleExpand).toHaveBeenCalledTimes(1);
    expect(onView).not.toHaveBeenCalled();

    render(3, true);
    expect(
      container
        .querySelector('.seneca-stmt-list-item__rows-toggle')
        ?.getAttribute('aria-expanded'),
    ).toBe('true');
  });

  const renderApprovedCell = (status: string, isReceipt: boolean, pendingReview: number) => {
    const root = mount();
    act(() => {
      root.render(
        <StatementsListItem
          statement={
            {
              id: `approved-${status}`,
              source: isReceipt ? 'scan' : 'statement',
              fileName: 'doc.pdf',
              status,
              createdAt: '2026-10-14T00:00:00Z',
              bankName: 'other',
              fileType: 'pdf',
            } as StatementsListItemProps['statement']
          }
          viewLabel="View"
          isReceipt={isReceipt}
          isProcessing={false}
          merchantLabel="Shop"
          amountLabel="8.90 ILS"
          dateLabel="10/14/2026"
          pendingReview={pendingReview}
          onView={() => undefined}
          onIconClick={() => undefined}
          columns={[{ id: 'approved', label: 'Approved', visible: true, order: 0 }]}
        />,
      );
    });
    const text = container.textContent;
    act(() => root.unmount());
    return text;
  };

  it('marks an approved receipt as approved and a draft one as not', () => {
    expect(renderApprovedCell('approved', true, 0)).toContain('Yes');
    expect(renderApprovedCell('draft', true, 1)).toContain('No');
  });

  it('does not call a parsed statement approved while its rows wait in Review', () => {
    expect(renderApprovedCell('completed', false, 3)).toContain('No');
    expect(renderApprovedCell('completed', false, 0)).toContain('Yes');
  });

  it("shows a system category in the reader's language and links it by its stored name", () => {
    appLocale.current = 'ru';
    const root = mount();
    act(() => {
      root.render(
        <StatementsListItem
          statement={
            {
              id: 'ru-category',
              source: 'scan',
              fileName: 'scan.jpg',
              status: 'draft',
              createdAt: '2026-10-14T00:00:00Z',
              bankName: 'other',
              fileType: 'image',
              category: { id: 'cat-ad', name: 'Advertising', color: null, icon: null },
            } as StatementsListItemProps['statement']
          }
          viewLabel="View"
          isReceipt
          isProcessing={false}
          merchantLabel="100 Telegram Stars"
          amountLabel="8.90 ILS"
          dateLabel="10/14/2026"
          onView={() => undefined}
          onIconClick={() => undefined}
          columns={[{ id: 'category', label: 'Category', visible: true, order: 0 }]}
        />,
      );
    });

    const link = container.querySelector('.seneca-stmt-category-link') as HTMLAnchorElement;
    expect(link.textContent).toContain('Реклама');
    expect(link.textContent).not.toContain('Advertising');
    expect(link.getAttribute('href')).toContain('focus=category%3Aadvertising');
    act(() => root.unmount());
  });
});
