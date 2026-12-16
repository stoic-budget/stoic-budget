// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DocumentTypeIcon } from './DocumentTypeIcon';

vi.mock('@/app/components/icons', () => ({
  FileImage: () => <i data-icon="image" />,
  FileSpreadsheet: () => <i data-icon="spreadsheet" />,
  FileText: () => <i data-icon="text" />,
}));

describe('DocumentTypeIcon', () => {
  it.each([
    ['image', 'image'],
    ['csv', 'spreadsheet'],
    ['xlsx', 'spreadsheet'],
    ['ofx', 'text'],
  ])('draws a stored type %s with the %s icon', (fileType, icon) => {
    const { container } = render(<DocumentTypeIcon fileType={fileType} fileName="pdf-export" />);
    expect(container.querySelector('[data-icon]')?.getAttribute('data-icon')).toBe(icon);
  });
});
