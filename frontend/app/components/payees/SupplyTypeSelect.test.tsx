// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { selectOption } from '@/app/test/select';

// What the build adds; empty as in the open-source build unless a test fills it.
const features = vi.hoisted(() => new Set<string>());
vi.mock('@/app/extensions/slots', () => ({ EXTENSION_FEATURES: features }));
vi.mock('@/app/i18n', () => ({
  useIntlayer: () =>
    new Proxy({}, { get: (_target, key) => ({ value: String(key), toString: () => String(key) }) }),
}));

import { SupplyTypeSelect } from './SupplyTypeSelect';

describe('SupplyTypeSelect', () => {
  beforeEach(() => features.clear());

  it('does not ask without the German VAT advance return', () => {
    const { container } = render(<SupplyTypeSelect value="" onChange={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('asks goods or services where the paid edition reads it', () => {
    features.add('ustva');
    const onChange = vi.fn();
    render(<SupplyTypeSelect value="" onChange={onChange} />);
    selectOption(screen.getByRole('combobox', { name: 'supplyTypeLabel' }), 'supplyServices');
    expect(onChange).toHaveBeenCalledWith('services');
  });
});
