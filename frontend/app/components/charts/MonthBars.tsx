import Skeleton from '@mui/material/Skeleton';
import Tooltip from '@mui/material/Tooltip';
import clsx from 'clsx';
import { PrivateAmount } from '@/app/components/ui/private-amount';
import { useLocale } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';

export interface MonthBar {
  /** `YYYY-MM`. */
  month: string;
  /** Null for a month with a row that had no exchange rate: a gap, not a zero. */
  value: number | null;
}

/**
 * Quiet bars, one a month, oldest first: as many columns as months (twelve on
 * most pages). With `onSelect` each bar is a button: pressing one picks its
 * month, pressing it again lets go.
 */
export function MonthBars({
  months,
  currency,
  tone,
  selected = null,
  onSelect,
}: {
  months: MonthBar[];
  currency: string;
  tone: string;
  selected?: string | null;
  onSelect?: (month: string | null) => void;
}): React.JSX.Element {
  const { locale } = useLocale();
  const highest = Math.max(...months.map(month => month.value ?? 0), 0);
  const monthName = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' });
  const longName = new Intl.DateTimeFormat(locale, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  return (
    <div
      className={clsx(
        'seneca-month-bars',
        months.length > 12 && 'seneca-month-bars--dense',
        selected && 'seneca-month-bars--picked',
      )}
      style={{ '--month-bars-count': months.length } as React.CSSProperties}
    >
      {months.map(({ month, value }) => {
        const date = new Date(`${month}-01T00:00:00Z`);
        const content = (
          <>
            <span
              className="seneca-month-bars__fill"
              style={{
                height: highest > 0 && value !== null ? `${(value / highest) * 90}%` : 0,
                background: tone,
              }}
            />
            <span className="seneca-month-bars__label">{monthName.format(date)}</span>
          </>
        );
        const amount = value === null ? '—' : formatMoney(value, currency, locale);
        const title = `${longName.format(date)}: ${amount}`;
        const bar = onSelect ? (
          <button
            type="button"
            className={clsx(
              'seneca-month-bars__bar',
              month === selected && 'seneca-month-bars__bar--selected',
            )}
            aria-label={title}
            aria-pressed={month === selected}
            onClick={() => onSelect(month === selected ? null : month)}
          >
            {content}
          </button>
        ) : (
          <div className="seneca-month-bars__bar">{content}</div>
        );
        // Not the native `title`: the browser holds that back for about a second.
        return (
          <Tooltip
            key={month}
            title={
              <>
                {longName.format(date)}: <PrivateAmount>{amount}</PrivateAmount>
              </>
            }
            followCursor
            disableInteractive
            // It follows the cursor, so on keyboard focus it would open wherever the mouse last was.
            disableFocusListener
            // A held finger sends no cursor to follow: the hint would open in the page's corner.
            disableTouchListener
            enterDelay={0}
            leaveDelay={0}
            slotProps={{ transition: { timeout: 0 } }}
          >
            {bar}
          </Tooltip>
        );
      })}
    </div>
  );
}

/** A picked bar's month as the transaction list's date bounds, both days included. */
export function monthBounds(month: string): { date_from: string; date_to: string } {
  const [year, index] = month.split('-').map(Number);
  return {
    date_from: `${month}-01`,
    date_to: new Date(Date.UTC(year, index, 0)).toISOString().slice(0, 10),
  };
}

/** `YYYY-MM` as the reader says it: "March 2026". */
export function monthLabel(month: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${month}-01T00:00:00Z`));
}

const MONTH_KEYS = Array.from({ length: 12 }, (_, index) => `m${index}`);

/** The bars while they load: twelve empty ones of the same shape. */
export function MonthBarsSkeleton(): React.JSX.Element {
  return (
    <div className="seneca-month-bars" aria-busy="true">
      {MONTH_KEYS.map(key => (
        <div key={key} className="seneca-month-bars__bar">
          <Skeleton
            variant="rectangular"
            width="100%"
            height="60%"
            // The bar's own shape (seneca-month-bars__fill).
            sx={{ maxWidth: 28, borderRadius: '4px 4px 0 0' }}
          />
          <Skeleton variant="text" width={24} height={16} />
        </div>
      ))}
    </div>
  );
}
