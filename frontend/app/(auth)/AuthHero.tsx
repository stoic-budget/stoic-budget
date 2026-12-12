import { useIntlayer, useLocale } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import { useCategoryName } from '@/app/lib/use-category-name';

const FILE_NAME = 'nordbank.pdf';

/** An invented statement: the line as a bank prints it, and what the app makes of it. */
const ROWS = [
  { line: 'KESTREL ANALYTICS GMBH GEHALT', category: 'Salary', amount: 4800, tone: 1 },
  { line: 'SEPA LINDENHOF IMMOBILIEN MIETE', category: 'Rent', amount: -1450, tone: 4 },
  { line: 'CARD 4418 GRUENMARKT 0093', category: 'Groceries', amount: -386.4, tone: 3 },
  { line: 'VOLTWERK ABSCHLAG 11', category: 'Utilities', amount: -192.5, tone: 5 },
  { line: 'CARD 4418 BLAUTRAM TICKETS', category: 'Transport', amount: -149, tone: 2 },
] as const;

const SPENT = ROWS.filter(row => row.amount < 0);

const toneOf = (tone: number): string => `var(--cat-tone-${tone})`;

/**
 * The quiet right half of the auth pages: what the product does in one line,
 * and a fragment of it doing that. Styles: `.seneca-auth-hero` in _auth.scss.
 */
export function AuthHero(): React.JSX.Element {
  const { headline, formats } = useIntlayer('authHero');
  const { locale } = useLocale();
  const categoryName = useCategoryName();

  return (
    <div className="seneca-auth-hero">
      <p className="seneca-auth-hero__headline">{headline}</p>
      <p className="seneca-auth-hero__formats">{formats}</p>
      {/* A picture of the product: nothing in it is for a screen reader. */}
      <div className="seneca-auth-hero__statement" aria-hidden="true">
        <div className="seneca-auth-hero__file">{FILE_NAME}</div>
        {ROWS.map(row => (
          <div key={row.category} className="seneca-auth-hero__row">
            <div>
              <div className="seneca-auth-hero__category">
                <span className="seneca-auth-hero__dot" style={{ background: toneOf(row.tone) }} />
                {categoryName(row.category)}
              </div>
              <div className="seneca-auth-hero__line">{row.line}</div>
            </div>
            <div className="seneca-auth-hero__amount">{formatMoney(row.amount, 'EUR', locale)}</div>
          </div>
        ))}
        <div className="seneca-auth-hero__bar">
          {SPENT.map(row => (
            <span
              key={row.category}
              style={{ flexGrow: -row.amount, background: toneOf(row.tone) }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
