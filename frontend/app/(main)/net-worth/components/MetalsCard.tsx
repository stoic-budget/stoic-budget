'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useMemo, useState } from 'react';
import { Plus, Trash2 } from '@/app/components/icons';
import { PRIVATE_CLASS, PrivateAmount } from '@/app/components/ui/private-amount';
import { Select } from '@/app/components/ui/select';
import { useIntlayer } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import {
  type LotDetailsInput,
  type Metal,
  type MetalLot,
  type MetalTotals,
  useMetals,
} from '../hooks/useMetals';
import { AddLotDialog, METAL_KEYS } from './AddLotDialog';
import { LotDetailsDialog } from './LotDetailsDialog';
import { MetalGain } from './MetalGain';
import { MetalPriceAge, MetalPriceFrom } from './MetalPriceAge';
import { CardTitle, cardSx } from './net-worth-ui';
import { SellLotDialog } from './SellLotDialog';

/** Germany is the only jurisdiction whose holding period this card states. */
const HOLDING_PERIOD_JURISDICTIONS = ['DE'];

type SortKey = 'newest' | 'roiHigh' | 'roiLow';

const table = {
  width: '100%',
  borderCollapse: 'collapse',
  '& th': {
    textAlign: 'left',
    py: 0.5,
    pr: 2,
    color: 'text.secondary',
    fontSize: 12,
    whiteSpace: 'nowrap',
  },
  '& td': {
    py: 0.75,
    pr: 2,
    borderTop: 1,
    borderColor: 'divider',
    fontSize: 14,
    whiteSpace: 'nowrap',
  },
} as const;

interface MetalsCardProps {
  currency: string;
  locale: string;
  /** Drawn inside the Holdings section, which supplies the frame and the title. */
  embedded?: boolean;
}

function formatOunces(value: number, locale: string): string {
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(value)} ozt`;
}

/** One metal's totals, with the discount that decides what a sale would bring. */
function MetalTotalsRow({
  totals,
  currency,
  locale,
  saving,
  showSilverVat,
  onDiscount,
}: {
  totals: MetalTotals;
  currency: string;
  locale: string;
  saving: boolean;
  showSilverVat: boolean;
  onDiscount: (metal: Metal, percent: number) => void;
}) {
  const t = useIntlayer('netWorthPage');
  const [discount, setDiscount] = useState(String(totals.dealerDiscount));
  const money = (value: number) => formatMoney(value, currency, locale);

  return (
    <Box sx={{ mt: 2 }} data-testid={`metal-total-${totals.metal}`}>
      <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'center' }}>
        <Typography
          variant="subtitle1"
          sx={{
            fontWeight: 600,
          }}
        >
          {t[METAL_KEYS[totals.metal] as 'metalGold']}
        </Typography>
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
          }}
        >
          {formatOunces(totals.fineOunces, locale)}
        </Typography>
        <Typography variant="body2">
          <strong className={PRIVATE_CLASS}>{money(totals.value)}</strong>
        </Typography>
        <MetalGain
          gain={totals.gain}
          unpricedLots={totals.unpricedLots}
          // No cost per ounce with unpriced lots: none of them has a price.
          known={totals.costPerOunce !== null || totals.unpricedLots === 0}
          money={money}
        />
        {totals.costPerOunce !== null && (
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
            }}
          >
            {t.costPerOunce}: <PrivateAmount>{money(totals.costPerOunce)}</PrivateAmount>
          </Typography>
        )}
        {totals.realized !== 0 && (
          <Typography
            variant="body2"
            sx={{
              color:
                totals.realized === null
                  ? 'text.secondary'
                  : totals.realized >= 0
                    ? 'success.main'
                    : 'error.main',
            }}
            data-testid={`metal-realized-${totals.metal}`}
          >
            {t.realized}:{' '}
            <PrivateAmount>
              {totals.realized === null
                ? '—'
                : `${totals.realized >= 0 ? '+' : '−'}${money(Math.abs(totals.realized))}`}
            </PrivateAmount>
          </Typography>
        )}
        <TextField
          size="small"
          label={t.dealerDiscount.value}
          value={discount}
          onChange={event => setDiscount(event.target.value)}
          onBlur={() => {
            const percent = Number(discount.replace(/^(\d+),(\d{1,2})$/, '$1.$2'));
            if (Number.isFinite(percent) && percent !== totals.dealerDiscount) {
              onDiscount(totals.metal, Math.min(Math.max(percent, 0), 90));
            }
          }}
          disabled={saving}
          sx={{ width: 150 }}
          slotProps={{
            htmlInput: { inputMode: 'decimal' },
          }}
        />
        <MetalPriceFrom pricedAt={totals.pricedAt} />
      </Box>
      {showSilverVat && totals.metal === 'XAG' && (
        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary',
          }}
        >
          {t.silverVatNote}
        </Typography>
      )}
    </Box>
  );
}

/**
 * Physical gold, silver, platinum and palladium. A lot is entered as pieces,
 * weight and fineness; the card shows the fine weight the spot price applies
 * to, what the metal cost per ounce, and what a dealer would actually pay for
 * it — the number a decision to sell is made against.
 */
export function MetalsCard({ currency, locale, embedded = false }: MetalsCardProps) {
  const t = useIntlayer('netWorthPage');
  const {
    summary,
    saving,
    addLot,
    deleteLot,
    updateLot,
    uploadPhoto,
    removePhoto,
    sellLot,
    setDealerDiscount,
    refreshPrices,
  } = useMetals();
  const [sort, setSort] = useState<SortKey>('newest');
  const [selling, setSelling] = useState<MetalLot | null>(null);
  const [viewing, setViewing] = useState<MetalLot | null>(null);
  const [adding, setAdding] = useState(false);
  const money = (value: number) => formatMoney(value, currency, locale);
  const lots = summary?.lots ?? [];
  const sales = summary?.sales ?? [];
  const showHoldingPeriod = HOLDING_PERIOD_JURISDICTIONS.includes(summary?.jurisdiction ?? '');

  const sorted = useMemo(() => {
    if (sort === 'newest') return lots;
    // A lot with no cost has no ROI; those sink to the bottom either way.
    const rank = (lot: MetalLot) => lot.roi ?? Number.NEGATIVE_INFINITY;
    return [...lots].sort((a, b) => (sort === 'roiHigh' ? rank(b) - rank(a) : rank(a) - rank(b)));
  }, [lots, sort]);

  return (
    <Box sx={embedded ? undefined : cardSx} data-testid="metals-card">
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: 2,
          flexWrap: 'wrap',
        }}
      >
        <Box>
          {/* Inside Holdings the section header already names it. */}
          {embedded ? null : <CardTitle>{t.metalsTitle}</CardTitle>}
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
              mt: embedded ? 0 : 0.5,
            }}
          >
            {t.metalsHint}
          </Typography>
        </Box>
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
          {lots.length > 1 && (
            <Select
              size="small"
              value={sort}
              onChange={value => setSort(value as SortKey)}
              inputProps={{ 'aria-label': t.sortBy.value }}
              options={[
                { value: 'newest', label: t.sortNewest.value },
                { value: 'roiHigh', label: t.sortRoiHigh.value },
                { value: 'roiLow', label: t.sortRoiLow.value },
              ]}
              sx={{ minWidth: 150 }}
            />
          )}
          {lots.length > 0 && (
            <Button
              size="small"
              variant="outlined"
              disabled={saving}
              onClick={() => refreshPrices()}
            >
              {t.refreshPrices}
            </Button>
          )}
          {lots.length > 0 && (
            <Button size="small" variant="text" onClick={() => setAdding(true)}>
              <Plus size={16} aria-hidden />
              {t.addMetal}
            </Button>
          )}
        </Box>
      </Box>

      {/* Nothing yet: one quiet line and a way to add, no form on the page. */}
      {lots.length === 0 && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mt: 2 }}>
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
            }}
          >
            {t.noLots}
          </Typography>
          <Button size="small" variant="text" onClick={() => setAdding(true)}>
            <Plus size={16} aria-hidden />
            {t.addMetal}
          </Button>
        </Box>
      )}

      {(summary?.byMetal ?? []).map(totals => (
        <MetalTotalsRow
          key={totals.metal}
          totals={totals}
          currency={currency}
          locale={locale}
          saving={saving}
          showSilverVat={showHoldingPeriod}
          onDiscount={setDealerDiscount}
        />
      ))}
      <MetalPriceAge lots={lots} />

      {lots.length > 0 && (
        <Box sx={{ overflowX: 'auto', mt: 1 }}>
          <Box component="table" sx={table}>
            <thead>
              <tr>
                <th>{t.holdingName}</th>
                <th>{t.fineWeight}</th>
                <th>{t.costPerOunce}</th>
                <th>{t.paid}</th>
                <th>{t.premium}</th>
                <th>{t.value}</th>
                <th>{t.dealerValue}</th>
                <th>{t.roi}</th>
                <th>{t.gain}</th>
                <th aria-label={t.sell.value} />
              </tr>
            </thead>
            <tbody>
              {sorted.map(lot => (
                <tr key={lot.id}>
                  <td>
                    <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                      {lot.photoUrl && (
                        <Box
                          component="img"
                          src={lot.photoUrl}
                          alt=""
                          sx={{ width: 28, height: 28, objectFit: 'cover', borderRadius: 0.5 }}
                        />
                      )}
                      <Box
                        component="button"
                        type="button"
                        onClick={() => setViewing(lot)}
                        sx={{
                          background: 'none',
                          border: 0,
                          p: 0,
                          font: 'inherit',
                          color: 'inherit',
                          cursor: 'pointer',
                          textAlign: 'left',
                          textDecoration: 'underline',
                          textDecorationStyle: 'dotted',
                        }}
                      >
                        {lot.name}
                      </Box>
                    </Box>
                    <Typography
                      component="span"
                      variant="caption"
                      sx={{
                        color: 'text.secondary',
                      }}
                    >
                      {' '}
                      {t[METAL_KEYS[lot.metal] as 'metalGold'].value} · {lot.quantity} ×{' '}
                      {lot.unitWeight} {lot.weightUnit}
                      {lot.purity < 1 ? ` · ${lot.purity}` : ''}
                      {lot.acquiredOn ? ` · ${lot.acquiredOn}` : ''}
                      {lot.storageLocation ? ` · ${lot.storageLocation}` : ''}
                    </Typography>
                    {showHoldingPeriod && lot.taxFreeFrom && (
                      <Typography
                        component="div"
                        variant="caption"
                        data-testid={`tax-free-${lot.id}`}
                        sx={{
                          color: 'text.secondary',
                        }}
                      >
                        {t.taxFreeFrom.value.replace('{{date}}', lot.taxFreeFrom)}
                      </Typography>
                    )}
                  </td>
                  <td>{formatOunces(lot.fineOunces, locale)}</td>
                  <td className={PRIVATE_CLASS}>
                    {lot.costPerOunce === null ? '—' : money(lot.costPerOunce)}
                  </td>
                  <td className={PRIVATE_CLASS}>{lot.cost === null ? '—' : money(lot.cost)}</td>
                  <td>
                    {lot.premium === null ? (
                      '—'
                    ) : (
                      <>
                        <PrivateAmount>
                          {`${lot.premium >= 0 ? '+' : '−'}${money(Math.abs(lot.premium))}`}
                        </PrivateAmount>
                        {lot.premiumPercent === null ? '' : ` (${lot.premiumPercent}%)`}
                      </>
                    )}
                  </td>
                  <td className={PRIVATE_CLASS}>{lot.noRate ? '—' : money(lot.value)}</td>
                  <td className={PRIVATE_CLASS}>{lot.noRate ? '—' : money(lot.dealerValue)}</td>
                  <td>
                    {lot.roi === null ? (
                      '—'
                    ) : (
                      <Typography
                        component="span"
                        variant="body2"
                        sx={{ color: lot.roi >= 0 ? 'success.main' : 'error.main' }}
                      >
                        {lot.roi >= 0 ? '+' : '−'}
                        {Math.abs(lot.roi)}%
                      </Typography>
                    )}
                  </td>
                  <td>
                    {lot.gain === null ? (
                      '—'
                    ) : (
                      <Typography
                        component="span"
                        variant="body2"
                        className={PRIVATE_CLASS}
                        sx={{ color: lot.gain >= 0 ? 'success.main' : 'error.main' }}
                      >
                        {lot.gain >= 0 ? '+' : '−'}
                        {money(Math.abs(lot.gain))}
                      </Typography>
                    )}
                  </td>
                  <td>
                    <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center' }}>
                      <Button
                        size="small"
                        variant="text"
                        disabled={saving}
                        onClick={() => setSelling(lot)}
                      >
                        {t.sell}
                      </Button>
                      <IconButton
                        size="small"
                        aria-label={`${t.delete.value} ${lot.name}`}
                        disabled={saving}
                        onClick={() => deleteLot(lot.id)}
                      >
                        <Trash2 size={14} />
                      </IconButton>
                    </Box>
                  </td>
                </tr>
              ))}
            </tbody>
          </Box>
        </Box>
      )}

      <AddLotDialog
        open={adding}
        currency={currency}
        saving={saving}
        onClose={() => setAdding(false)}
        onAdd={addLot}
      />

      {sales.length > 0 && (
        <Box sx={{ mt: 3 }} data-testid="metal-sales">
          <Box sx={{ display: 'flex', gap: 2, alignItems: 'baseline', flexWrap: 'wrap' }}>
            <CardTitle>{t.salesTitle}</CardTitle>
            <Typography
              data-testid="metal-realized-total"
              variant="body2"
              sx={{
                color:
                  summary?.realized == null
                    ? 'text.secondary'
                    : summary.realized >= 0
                      ? 'success.main'
                      : 'error.main',
              }}
            >
              {t.realized}:{' '}
              <PrivateAmount>
                {summary?.realized == null
                  ? '—'
                  : `${summary.realized >= 0 ? '+' : '−'}${money(Math.abs(summary.realized))}`}
              </PrivateAmount>
            </Typography>
          </Box>
          <Box sx={{ overflowX: 'auto' }}>
            <Box component="table" sx={table}>
              <thead>
                <tr>
                  <th>{t.holdingName}</th>
                  <th>{t.soldOn}</th>
                  <th>{t.fineWeight}</th>
                  <th>{t.proceeds}</th>
                  <th>{t.paid}</th>
                  <th>{t.realized}</th>
                </tr>
              </thead>
              <tbody>
                {sales.map(sale => (
                  <tr key={sale.id}>
                    <td>
                      {sale.lotName}
                      <Typography
                        component="span"
                        variant="caption"
                        sx={{
                          color: 'text.secondary',
                        }}
                      >
                        {' '}
                        {t[METAL_KEYS[sale.metal] as 'metalGold'].value} · {sale.quantity}
                        {sale.counterparty ? ` · ${sale.counterparty}` : ''}
                      </Typography>
                    </td>
                    <td>{sale.soldOn}</td>
                    <td>{formatOunces(sale.fineOunces, locale)}</td>
                    <td className={PRIVATE_CLASS}>
                      {sale.proceeds === null ? '—' : money(sale.proceeds)}
                    </td>
                    <td className={PRIVATE_CLASS}>
                      {sale.costBasis === null ? '—' : money(sale.costBasis)}
                    </td>
                    <td>
                      {sale.realized === null ? (
                        '—'
                      ) : (
                        <Typography
                          component="span"
                          variant="body2"
                          className={PRIVATE_CLASS}
                          sx={{ color: sale.realized >= 0 ? 'success.main' : 'error.main' }}
                        >
                          {sale.realized >= 0 ? '+' : '−'}
                          {money(Math.abs(sale.realized))}
                        </Typography>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </Box>
          </Box>
        </Box>
      )}

      <LotDetailsDialog
        lot={viewing}
        currency={currency}
        locale={locale}
        saving={saving}
        onClose={() => setViewing(null)}
        onSave={async (lot, input: LotDetailsInput) => {
          await updateLot(lot.id, input);
          setViewing(null);
        }}
        onUploadPhoto={async (lot, file) => {
          await uploadPhoto(lot.id, file);
          setViewing(null);
        }}
        onRemovePhoto={async lot => {
          await removePhoto(lot.id);
          setViewing(null);
        }}
      />

      <SellLotDialog
        lot={selling}
        currency={currency}
        locale={locale}
        saving={saving}
        onClose={() => setSelling(null)}
        onConfirm={async (lot, input) => {
          await sellLot(lot.id, input);
          setSelling(null);
        }}
      />
    </Box>
  );
}
