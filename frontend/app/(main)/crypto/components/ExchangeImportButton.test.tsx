import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ExchangeImportButton } from './ExchangeImportButton';

const labels = {
  button: 'Import from an exchange',
  hint: 'A Coinbase, Binance or Kraken history export (CSV)',
  failed: 'Could not read the file',
  done: 'Rows imported',
};

function pick(file: File): void {
  const input = screen.getByTestId('exchange-csv-input') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [file] } });
}

const csv = (): File => new File(['a,b\n1,2'], 'history.csv', { type: 'text/csv' });

describe('ExchangeImportButton', () => {
  it('reports what the import brought in', async () => {
    const onImport = vi.fn().mockResolvedValue({
      exchange: 'Kraken',
      imported: 12,
      skipped: 0,
      walletId: 'w-1',
    });

    render(<ExchangeImportButton importing={false} labels={labels} onImport={onImport} />);
    pick(csv());

    await waitFor(() => expect(screen.getByText(/Kraken/)).toBeInTheDocument());
    expect(screen.getByText(/12/)).toBeInTheDocument();
  });

  it.each([
    [1, 'Corrected: 1 earlier row'],
    [12, 'Corrected: 12 earlier rows'],
  ])('says how many earlier rows it corrected (%i)', async (corrected, text) => {
    const onImport = vi.fn().mockResolvedValue({
      exchange: 'Kraken',
      imported: 0,
      skipped: 0,
      walletId: 'w-1',
      corrected,
    });

    render(<ExchangeImportButton importing={false} labels={labels} onImport={onImport} />);
    pick(csv());

    await waitFor(() => expect(screen.getByText(new RegExp(`${text}$`))).toBeInTheDocument());
  });

  it('says nothing about corrections when there were none', async () => {
    const onImport = vi.fn().mockResolvedValue({
      exchange: 'Kraken',
      imported: 0,
      skipped: 0,
      walletId: 'w-1',
    });

    render(<ExchangeImportButton importing={false} labels={labels} onImport={onImport} />);
    pick(csv());

    await waitFor(() => expect(screen.getByText(/Kraken/)).toBeInTheDocument());
    expect(screen.queryByText(/earlier row/)).not.toBeInTheDocument();
  });

  it('names the coins it recognised by itself and the ones to choose', async () => {
    const onImport = vi.fn().mockResolvedValue({
      exchange: 'Binance',
      imported: 2,
      skipped: 1,
      walletId: 'w-1',
      matchedCoins: [
        { ticker: 'BNB', coingeckoId: 'bnb-coin-one', name: 'Bnb One' },
        { ticker: 'XRP', coingeckoId: 'xrp-coin-one', name: 'Xrp One' },
      ],
      unknownCoins: ['TON'],
    });

    render(<ExchangeImportButton importing={false} labels={labels} onImport={onImport} />);
    pick(csv());

    await waitFor(() => expect(screen.getByText(/Bnb One \(BNB\), Xrp One \(XRP\)/)).toBeInTheDocument());
    expect(screen.getByText(/Choose the coin for TON/)).toBeInTheDocument();
  });

  it('says which coins still wait for a price, so the import does not look whole', async () => {
    const onImport = vi.fn().mockResolvedValue({
      exchange: 'Binance',
      imported: 0,
      skipped: 1,
      walletId: 'w-1',
      pendingCoins: ['QQZ'],
    });

    render(<ExchangeImportButton importing={false} labels={labels} onImport={onImport} />);
    pick(csv());

    await waitFor(() =>
      expect(screen.getByText(/No prices for QQZ yet: the app fills them in by itself/)).toBeInTheDocument(),
    );
  });

  it('says the file was not understood rather than failing silently', async () => {
    render(
      <ExchangeImportButton
        importing={false}
        labels={labels}
        onImport={vi.fn().mockResolvedValue(null)}
      />,
    );
    pick(csv());

    await waitFor(() => expect(screen.getByText(labels.failed)).toBeInTheDocument());
  });

  it('lets the same file be chosen twice in a row', async () => {
    const onImport = vi.fn().mockResolvedValue(null);
    render(<ExchangeImportButton importing={false} labels={labels} onImport={onImport} />);

    pick(csv());
    await waitFor(() => expect(onImport).toHaveBeenCalledTimes(1));
    pick(csv());
    await waitFor(() => expect(onImport).toHaveBeenCalledTimes(2));
  });
});
