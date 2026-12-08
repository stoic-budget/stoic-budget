'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Select from '@mui/material/Select';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { useIntlayer } from '@/app/i18n';
import { readTypedNumber, readTypedPrice } from '@/app/lib/typed-price';
import {
  ASSET_CLASSES,
  type InvestmentAccount,
  type InvestmentAssetClass,
} from '../hooks/useInvestments';
import { ASSET_CLASS_KEYS } from './asset-class-keys';

const DECIMAL_INPUT = { htmlInput: { inputMode: 'decimal' as const } };

export function AddHoldingRow({
  account,
  onAdd,
  saving,
}: {
  account: InvestmentAccount;
  onAdd: (input: {
    symbol?: string | null;
    name?: string;
    assetClass: InvestmentAssetClass;
    quantity: number;
    price?: number;
    priceCurrency?: string;
  }) => Promise<unknown>;
  saving: boolean;
}) {
  const t = useIntlayer('netWorthPage');
  const [symbol, setSymbol] = useState('');
  const [name, setName] = useState('');
  const [assetClass, setAssetClass] = useState<InvestmentAssetClass>('etf');
  const [quantity, setQuantity] = useState('');
  const [price, setPrice] = useState('');
  const typedPrice = readTypedPrice(price);
  const quantityValue = readTypedNumber(quantity);
  const canSave = (symbol.trim() || name.trim()) && (quantityValue ?? 0) > 0 && typedPrice !== null;

  const submit = async () => {
    await onAdd({
      symbol: symbol.trim() || null,
      name: name.trim() || undefined,
      assetClass,
      quantity: quantityValue ?? 0,
      // Empty price with a symbol: the server fetches one.
      price: typedPrice ?? undefined,
      priceCurrency: account.currency,
    });
    setSymbol('');
    setName('');
    setQuantity('');
    setPrice('');
  };

  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center', mt: 1.5 }}>
      <TextField
        size="small"
        label={t.symbol.value}
        value={symbol}
        onChange={event => setSymbol(event.target.value)}
        sx={{ width: 120 }}
      />
      <TextField
        size="small"
        label={t.holdingName.value}
        value={name}
        onChange={event => setName(event.target.value)}
        sx={{ width: 160 }}
      />
      <Select
        size="small"
        value={assetClass}
        onChange={event => setAssetClass(event.target.value as InvestmentAssetClass)}
        inputProps={{ 'aria-label': t.assetClass.value }}
      >
        {ASSET_CLASSES.map(item => (
          <MenuItem key={item} value={item}>
            {t[ASSET_CLASS_KEYS[item] as 'classStock']}
          </MenuItem>
        ))}
      </Select>
      <TextField
        size="small"
        label={t.quantity.value}
        value={quantity}
        onChange={event => setQuantity(event.target.value)}
        sx={{ width: 100 }}
        slotProps={DECIMAL_INPUT}
      />
      <TextField
        size="small"
        label={`${t.price.value} (${account.currency})`}
        value={price}
        error={typedPrice === null}
        onChange={event => setPrice(event.target.value)}
        sx={{ width: 130 }}
        slotProps={DECIMAL_INPUT}
      />
      <Button size="small" variant="outlined" disabled={!canSave || saving} onClick={submit}>
        {t.addHolding}
      </Button>
    </Box>
  );
}
