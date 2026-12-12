'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import CustomDatePicker from '@/app/components/CustomDatePicker';
import { ChevronDown } from '@/app/components/icons';
import { ModalFooter, ModalShell } from '@/app/components/ui/modal-shell';
import { useIntlayer } from '@/app/i18n';
import { readTypedMoney } from '@/app/lib/typed-money';
import { readTypedNumber } from '@/app/lib/typed-price';
import {
  METALS,
  type Metal,
  type MetalLotInput,
  WEIGHT_UNITS,
  type WeightUnit,
} from '../hooks/useMetals';

/** Dictionary key per metal; the codes are ISO 4217, the names are not. */
export const METAL_KEYS: Record<Metal, string> = {
  XAU: 'metalGold',
  XAG: 'metalSilver',
  XPT: 'metalPlatinum',
  XPD: 'metalPalladium',
};

/** Labels stay above the fields, so a filled-in form still says what each value is. */
export const LABEL_ON_TOP = { inputLabel: { shrink: true } } as const;

/**
 * Adding a lot, in a dialog rather than a row of nine fields on the page: what
 * values a lot (metal, pieces, weight, fineness) up front, what it cost and
 * where it came from under "More details".
 */
export function AddLotDialog({
  open,
  currency,
  saving,
  onClose,
  onAdd,
}: {
  open: boolean;
  currency: string;
  saving: boolean;
  onClose: () => void;
  onAdd: (input: MetalLotInput) => Promise<unknown>;
}) {
  const t = useIntlayer('netWorthPage');
  const [metal, setMetal] = useState<Metal>('XAU');
  const [name, setName] = useState('');
  const [pieces, setPieces] = useState('1');
  const [unitWeight, setUnitWeight] = useState('');
  const [weightUnit, setWeightUnit] = useState<WeightUnit>('ozt');
  const [purity, setPurity] = useState('');
  const [paid, setPaid] = useState('');
  const [acquiredOn, setAcquiredOn] = useState('');
  const [dealer, setDealer] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);

  // A fineness is a fraction: 999 would value the lot a thousand times over.
  const purityValue = readTypedNumber(purity);
  const purityInvalid =
    purityValue === null || (purityValue !== undefined && !(purityValue > 0 && purityValue <= 1));
  const paidValue = paid.trim() ? readTypedMoney(paid, currency) : undefined;
  const piecesValue = readTypedNumber(pieces);
  const unitWeightValue = readTypedNumber(unitWeight);
  const canSave =
    (piecesValue ?? 0) > 0 &&
    (unitWeightValue ?? 0) > 0 &&
    !purityInvalid &&
    paidValue !== null &&
    !saving;

  const submit = async () => {
    await onAdd({
      metal,
      name: name.trim() || undefined,
      quantity: piecesValue ?? 0,
      unitWeight: unitWeightValue ?? 0,
      weightUnit,
      purity: purityValue ?? undefined,
      costTotal: paidValue ?? undefined,
      costCurrency: paid.trim() ? currency : undefined,
      acquiredOn: acquiredOn || undefined,
      counterparty: dealer.trim() || undefined,
    });
    setName('');
    setPieces('1');
    setUnitWeight('');
    setPurity('');
    setPaid('');
    setAcquiredOn('');
    setDealer('');
    setMoreOpen(false);
    onClose();
  };

  if (!open) {
    return null;
  }

  return (
    <ModalShell
      isOpen
      onClose={onClose}
      title={t.addMetal.value}
      size="sm"
      footer={
        <ModalFooter
          onCancel={onClose}
          onConfirm={() => void submit()}
          confirmText={t.addLot.value}
          isConfirmLoading={saving}
          isConfirmDisabled={!canSave}
        />
      }
    >
      <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2, pt: 1 }}>
        <TextField
          select
          size="small"
          label={t.metal.value}
          value={metal}
          onChange={event => setMetal(event.target.value as Metal)}
          slotProps={LABEL_ON_TOP}
        >
          {METALS.map(item => (
            <MenuItem key={item} value={item}>
              {t[METAL_KEYS[item] as 'metalGold'].value}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          size="small"
          label={t.quantity.value}
          value={pieces}
          onChange={event => setPieces(event.target.value)}
          slotProps={{ ...LABEL_ON_TOP, htmlInput: { inputMode: 'decimal' } }}
        />
        <Box sx={{ display: 'flex', gap: 1 }}>
          <TextField
            size="small"
            label={t.unitWeight.value}
            value={unitWeight}
            onChange={event => setUnitWeight(event.target.value)}
            slotProps={{ ...LABEL_ON_TOP, htmlInput: { inputMode: 'decimal' } }}
            sx={{ flex: 1 }}
          />
          <TextField
            select
            size="small"
            label={t.weightUnit.value}
            value={weightUnit}
            onChange={event => setWeightUnit(event.target.value as WeightUnit)}
            slotProps={LABEL_ON_TOP}
            sx={{ width: 90 }}
          >
            {WEIGHT_UNITS.map(unit => (
              <MenuItem key={unit} value={unit}>
                {unit}
              </MenuItem>
            ))}
          </TextField>
        </Box>
        <TextField
          size="small"
          label={t.purity.value}
          value={purity}
          onChange={event => setPurity(event.target.value)}
          error={purityInvalid}
          placeholder="0.999"
          slotProps={{ ...LABEL_ON_TOP, htmlInput: { inputMode: 'decimal' } }}
        />
      </Box>

      <Button
        size="small"
        variant="text"
        aria-expanded={moreOpen}
        onClick={() => setMoreOpen(value => !value)}
        sx={{ mt: 2, px: 0, minWidth: 0, fontWeight: 400 }}
        endIcon={
          <ChevronDown
            size={14}
            style={{
              transform: moreOpen ? 'rotate(180deg)' : 'none',
              transition: 'transform 0.2s',
            }}
          />
        }
      >
        {t.moreDetails}
      </Button>
      {moreOpen && (
        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2, mt: 1.5 }}>
          <TextField
            size="small"
            label={t.holdingName.value}
            value={name}
            onChange={event => setName(event.target.value)}
            slotProps={LABEL_ON_TOP}
          />
          <TextField
            size="small"
            label={`${t.paid.value} (${currency})`}
            value={paid}
            error={paidValue === null}
            onChange={event => setPaid(event.target.value)}
            slotProps={{ ...LABEL_ON_TOP, htmlInput: { inputMode: 'decimal' } }}
          />
          <CustomDatePicker
            label={t.acquiredAt.value}
            value={acquiredOn}
            onChange={setAcquiredOn}
          />
          <TextField
            size="small"
            label={t.dealer.value}
            value={dealer}
            onChange={event => setDealer(event.target.value)}
            slotProps={LABEL_ON_TOP}
          />
        </Box>
      )}
    </ModalShell>
  );
}
