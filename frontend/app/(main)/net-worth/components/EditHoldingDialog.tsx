'use client';

import Box from '@mui/material/Box';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { ModalFooter, ModalShell } from '@/app/components/ui/modal-shell';
import { useIntlayer } from '@/app/i18n';
import { readTypedNumber, readTypedPrice } from '@/app/lib/typed-price';
import type { HoldingInput, InvestmentHolding } from '../hooks/useInvestments';

const LABEL_ON_TOP = { inputLabel: { shrink: true } } as const;
/** The longest ticker the server takes. */
const MAX_SYMBOL = 32;
const DECIMAL_INPUT = { ...LABEL_ON_TOP, htmlInput: { inputMode: 'decimal' as const } };

/**
 * A holding's ticker, quantity and price, corrected in place: deleting and
 * adding it again would lose its trades (#1373). Only what was changed is
 * sent; a holding with a ticker takes its price from the quote source.
 */
export function EditHoldingDialog({
  holding,
  saving,
  onClose,
  onSave,
}: {
  holding: InvestmentHolding;
  saving: boolean;
  onClose: () => void;
  onSave: (input: HoldingInput) => Promise<unknown>;
}) {
  const t = useIntlayer('netWorthPage');
  const trades = useIntlayer('investmentTrades');
  const [symbol, setSymbol] = useState(holding.symbol ?? '');
  const [quantity, setQuantity] = useState(String(holding.quantity));
  const [price, setPrice] = useState(String(holding.price));
  const quantityValue = readTypedNumber(quantity);
  const priceValue = readTypedPrice(price);

  const ticker = symbol.trim();
  // A ticker's price is the quote source's: a typed one would be replaced by the next refresh.
  const priceFromTicker = ticker !== '';
  const symbolInvalid = ticker.length > MAX_SYMBOL;
  // Trades say how much is held; the server refuses a typed quantity next to them.
  const quantityInvalid = !holding.hasTrades && (quantityValue == null || quantityValue < 0);
  const priceInvalid = !priceFromTicker && priceValue == null;

  const input: HoldingInput = {};
  if (ticker !== (holding.symbol ?? '')) input.symbol = ticker || null;
  if (!holding.hasTrades && quantityValue != null && quantityValue !== holding.quantity) {
    input.quantity = quantityValue;
  }
  if (!priceFromTicker && priceValue != null && priceValue !== holding.price) {
    input.price = priceValue;
  }
  const canSave =
    Object.keys(input).length > 0 && !(symbolInvalid || quantityInvalid || priceInvalid || saving);

  return (
    <ModalShell
      isOpen
      onClose={onClose}
      title={`${trades.edit.value} ${holding.name}`}
      size="sm"
      footer={
        <ModalFooter
          onCancel={onClose}
          onConfirm={async () => {
            await onSave(input);
            onClose();
          }}
          confirmText={t.save.value}
          isConfirmLoading={saving}
          isConfirmDisabled={!canSave}
        />
      }
    >
      <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2, pt: 1 }}>
        <TextField
          size="small"
          label={t.symbol.value}
          value={symbol}
          error={symbolInvalid}
          onChange={event => setSymbol(event.target.value)}
          slotProps={LABEL_ON_TOP}
          sx={{ gridColumn: '1 / -1' }}
        />
        <TextField
          size="small"
          label={t.quantity.value}
          value={quantity}
          disabled={holding.hasTrades}
          error={quantityInvalid}
          onChange={event => setQuantity(event.target.value)}
          slotProps={DECIMAL_INPUT}
        />
        <TextField
          size="small"
          label={`${t.price.value} (${holding.priceCurrency})`}
          value={price}
          disabled={priceFromTicker}
          error={priceInvalid}
          onChange={event => setPrice(event.target.value)}
          slotProps={DECIMAL_INPUT}
        />
        {priceFromTicker && (
          <Box sx={{ gridColumn: '1 / -1', color: 'text.secondary', typography: 'body2' }}>
            {t.priceFromTicker}
          </Box>
        )}
        {holding.hasTrades && (
          <Box sx={{ gridColumn: '1 / -1', color: 'text.secondary', typography: 'body2' }}>
            {trades.fromTradesHint}
          </Box>
        )}
      </Box>
    </ModalShell>
  );
}
