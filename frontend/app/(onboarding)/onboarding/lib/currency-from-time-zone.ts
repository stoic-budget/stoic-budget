/** The currency to start a workspace in, by the time zone the person picked. */
const ZONES: Record<string, string[]> = {
  GBP: ['Europe/London'],
  EUR: [
    'Europe/Dublin', 'Europe/Paris', 'Europe/Berlin', 'Europe/Madrid', 'Europe/Rome',
    'Europe/Amsterdam', 'Europe/Brussels', 'Europe/Vienna', 'Europe/Lisbon', 'Europe/Helsinki',
    'Europe/Athens', 'Europe/Zagreb', 'Europe/Sofia', 'Europe/Luxembourg', 'Europe/Bratislava',
    'Europe/Ljubljana', 'Europe/Tallinn', 'Europe/Riga', 'Europe/Vilnius', 'Europe/Malta',
    'Atlantic/Azores',
  ],
  CHF: ['Europe/Zurich'],
  SEK: ['Europe/Stockholm'],
  NOK: ['Europe/Oslo'],
  DKK: ['Europe/Copenhagen'],
  PLN: ['Europe/Warsaw'],
  CZK: ['Europe/Prague'],
  HUF: ['Europe/Budapest'],
  RON: ['Europe/Bucharest'],
  ISK: ['Atlantic/Reykjavik'],
  RSD: ['Europe/Belgrade'],
  TRY: ['Europe/Istanbul'],
  UAH: ['Europe/Kyiv', 'Europe/Kiev'],
  RUB: ['Europe/Moscow'],
  USD: [
    'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles',
    'America/Phoenix', 'America/Anchorage', 'Pacific/Honolulu', 'America/Detroit',
  ],
  CAD: [
    'America/Toronto', 'America/Vancouver', 'America/Edmonton', 'America/Winnipeg',
    'America/Halifax', 'America/St_Johns',
  ],
  MXN: ['America/Mexico_City'],
  BRL: ['America/Sao_Paulo'],
  ARS: ['America/Argentina/Buenos_Aires', 'America/Buenos_Aires'],
  CLP: ['America/Santiago'],
  COP: ['America/Bogota'],
  PEN: ['America/Lima'],
  JPY: ['Asia/Tokyo'],
  KRW: ['Asia/Seoul'],
  CNY: ['Asia/Shanghai'],
  HKD: ['Asia/Hong_Kong'],
  TWD: ['Asia/Taipei'],
  SGD: ['Asia/Singapore'],
  MYR: ['Asia/Kuala_Lumpur'],
  THB: ['Asia/Bangkok'],
  IDR: ['Asia/Jakarta'],
  PHP: ['Asia/Manila'],
  VND: ['Asia/Ho_Chi_Minh', 'Asia/Saigon'],
  INR: ['Asia/Kolkata', 'Asia/Calcutta'],
  PKR: ['Asia/Karachi'],
  BDT: ['Asia/Dhaka'],
  KZT: ['Asia/Almaty'],
  AED: ['Asia/Dubai'],
  SAR: ['Asia/Riyadh'],
  ILS: ['Asia/Jerusalem', 'Asia/Tel_Aviv'],
  EGP: ['Africa/Cairo'],
  ZAR: ['Africa/Johannesburg'],
  NGN: ['Africa/Lagos'],
  KES: ['Africa/Nairobi'],
  MAD: ['Africa/Casablanca'],
  AUD: [
    'Australia/Sydney', 'Australia/Melbourne', 'Australia/Brisbane', 'Australia/Perth',
    'Australia/Adelaide', 'Australia/Hobart', 'Australia/Darwin', 'Australia/Canberra',
  ],
  NZD: ['Pacific/Auckland'],
};

const BY_ZONE = new Map(
  Object.entries(ZONES).flatMap(([currency, zones]) => zones.map(zone => [zone, currency] as const)),
);

/** The currency of the zone's country, or null when the zone is unknown or has no one country. */
export function currencyFromTimeZone(timeZone: string | null | undefined): string | null {
  return (timeZone && BY_ZONE.get(timeZone)) || null;
}
