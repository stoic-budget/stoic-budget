import { BRANDS } from './brands';

/**
 * Brand marks for well-known services and shops, so they show instantly and
 * without asking anyone. A name not listed here falls back to the icon proxy,
 * which fetches a favicon by domain, or to the name's first letter.
 */
export interface VendorIcon {
  slug: string;
  /** A one-colour SVG of ours, drawn as a mask in the colour of the text. */
  src: string;
}

type Entry = { slug: string; alone: boolean };

/**
 * A name as words: lower case, no accents, "&" as "and", "+" as "plus", anything
 * else a separator. German umlauts are spelled out, as banks write them, so
 * "Über den Wolken" does not start with Uber.
 */
const wordsOf = (name: string): string[] =>
  name
    .toLowerCase()
    .normalize('NFC')
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/['’`]/g, '')
    .replace(/&/g, ' and ')
    .replace(/\+/g, ' plus ')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

const wordSet = (words: string): ReadonlySet<string> => new Set(words.split(' '));

/** Bank wording that may stand before the name: "POS PURCHASE VISA LIDL 0042". */
const LEADING_NOISE = wordSet(
  'pos purchase prepaid debit credit card visa mastercard maestro contactless payment ecom ' +
    'ecommerce online sepa lastschrift kartenzahlung ec cb paiement achat compra pago оплата ' +
    'покупка http https www',
);

/** A phone wallet before the name: "GOOGLE PAY LIDL 0042". */
const WALLETS = wordSet('google apple samsung');

/**
 * What may follow a name that stands alone: a company form or the end of a web address.
 * Endings that are also English words ("it", "us", "at", "be") are left out.
 */
const COMPANY_WORDS = wordSet(
  'ag gmbh kg se inc llc ltd limited plc corp co company sa sas sarl srl spa bv nv ab as oy ' +
    'com net org io app ai de ch fr es nl pl ie uk eu',
);

const BY_NAME = new Map<string, Entry>();
for (const { slug, names = [], alone = [] } of BRANDS) {
  for (const name of names) {
    BY_NAME.set(wordsOf(name).join(' '), { slug, alone: false });
  }
  for (const name of alone) {
    BY_NAME.set(wordsOf(name).join(' '), { slug, alone: true });
  }
}
const LONGEST = Math.max(...[...BY_NAME.keys()].map(name => name.split(' ').length));

const standsAlone = (rest: string[]): boolean =>
  rest
    .join(' ')
    .replace(/^(gmbh|ag|se) and co\b/, '$1')
    .split(' ')
    .every(word => word === '' || COMPANY_WORDS.has(word) || /\d/.test(word));

/** The words without the bank's own wording and card numbers before the name. */
function withoutNoise(words: string[]): string[] {
  const start = words.findIndex(
    (word, index) => !(LEADING_NOISE.has(word) || (index > 0 && /^\d+$/.test(word))),
  );
  const name = start === -1 ? [] : words.slice(start);
  return name.length > 2 && WALLETS.has(name[0]) && name[1] === 'pay' ? name.slice(2) : name;
}

/** The brand whose name these words start with: the longest name that fits decides. */
function brandAtStart(words: string[]): string | null {
  const name = withoutNoise(words);
  for (let size = Math.min(LONGEST, name.length); size > 0; size -= 1) {
    const entry = BY_NAME.get(name.slice(0, size).join(' '));
    if (entry) {
      return !entry.alone || standsAlone(name.slice(size)) ? entry.slug : null;
    }
  }
  return null;
}

/**
 * The brand mark for a vendor, payee or statement name, or null when none is
 * certain: whole words only, and only where the name starts. A wrong mark is
 * worse than a letter, and these names include people.
 */
export const resolveVendorIcon = (vendorName?: string | null): VendorIcon | null => {
  if (!vendorName) {
    return null;
  }
  // "PAYPAL *SPOTIFY": who was paid follows the payment service's star.
  const behindStar = vendorName.includes('*')
    ? brandAtStart(wordsOf(vendorName.slice(vendorName.lastIndexOf('*') + 1)))
    : null;
  const slug = behindStar ?? brandAtStart(wordsOf(vendorName));
  return slug ? { slug, src: `/images/vendor-icons/${slug}.svg` } : null;
};
