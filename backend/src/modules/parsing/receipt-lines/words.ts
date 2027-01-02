// What receipts call their lines, in the languages met so far. No shop is named.
const word = (list: string) => new RegExp(`(?<!\\p{L})(?:${list})`, 'iu');

export const TOTAL = word(
  'total|totaal|totale|totalt|summe|samtals|summa|yhteensä|å betale|att betala|sum(?!\\p{L})|skupaj|spolu|razem|suma(?!\\p{L})|somme|' +
    'balance due|amount due|endbetrag|endsumme|rechnungsbetrag|gesamtbetrag|restbetrag|factuurbedrag|te voldoen|до сплати|brutto(?!\\p{L})|to pay|te betalen|zu zahlen|à payer|a pagar|do zapłaty|celkem|ukupno|za platiti|importo|' +
    'итог|всего|сума|сумма|к оплате|разом|обща сума|барлығы|לתשלום|לחשלום|סה.{0,2}כ',
);
// Japanese and Chinese words stand against their figure with nothing between.
export const TOTAL_CJK = /合\s?計|总计|總計|应付/u;
export const SUBTOTAL = word(
  'sub[ -]?total|sous[ -]?total|zwischensumme|subtotaal|podsuma|sub[ -]?totale|delsumma|междинна|подытог|подсум|total ht|netto(?!\\p{L})',
);
export const SUBTOTAL_CJK = /小\s?計|小计/u;
export const TAX = word(
  'vat|tax|mwst|ptu|iva|tva|btw|ндс|пдв|ддс|moms|pdv|ddv|dph|gst|hst|pst|ust(?!\\p{L})|alv|vsk|mva|sprzeda|kwota|steuer|מע.{0,2}מ|חייב',
);
export const TAX_CJK = /外税|内税|税额|消費税|対象/u;
export const DISCOUNT = word(
  'rabat|opust|popust|discount|coupon|voucher|korting|bonus|sconto|remise|r[ée]duc|descuento|desconto|zniżk|zľava|sleva|' +
    'скидк|знижк|отстъпк|הנחה|saving|promo|akce|akcia|\\d{1,2} ?% off',
);
export const DISCOUNT_CJK = /値引|割引|优惠/u;
/** Money for packaging handed back or charged: never a reduction of the line above. */
export const DEPOSIT = word(
  'pfand|leergut|statiegeld|deposit|kaucja|záloha|zaloha|залог|pant(?!\\p{L})|consigne',
);
export const PAYMENT = word(
  'cash|card|karta|visa|mastercard|maestro|amex|debit|credit|gegeben|rückgeld|change|contant|contante|resto|esp[èe]ces|rendu|efectivo|cambio|' +
    'tarjeta|troco|dinheiro|наличн|безнал|готівк|решта|сдача|в брой|ресто|אשראי|עודף|מזומן|שולם|reszta|gotówka|hotovosť|hotovost|' +
    'given|tender|paid|kort|karte|płatno|greiðsl|kontant|käteinen|kortti|bar(?!\\p{L})',
);
export const PAYMENT_CJK = /クレジット|お預|お釣|現金|支付|找零/u;
/** What cash given back is called; the figures say whether a row is that ("Cambio olio" is work). */
export const CHANGE = word(
  'change|rückgeld|wechselgeld|restgeld|herausgabe|zurück|wisselgeld|vuelto|växel|byttepenge|vráceno|resto|rendu|cambio|troco|reszta|решта|сдача|ресто|עודף',
);
export const CHANGE_CJK = /お釣|找零/u;
/** "Gesamtbetrag inkl. MwSt": the tax is named, but the figure is the whole. */
export const INCLUDED = word('inkl|incl|einschl');
/** Points or a gift card that pay a part of the total. */
export const PAID_PART = word('points|punkt|punten|payback|gift ?card|geschenkkarte|cadeaukaart');
/**
 * "Gesamt" is the total where it opens the row ("Artikel gesamt 2" counts goods), or where its
 * figure follows from the total above.
 */
export const GESAMT = /(?<!\p{L})gesamt(?:preis)?(?!\p{L})/iu;
export const GESAMT_FIRST = /^\P{L}*gesamt(?:preis)?(?!\p{L})/iu;
/** "You saved", a count of goods: a figure that is not a price. */
export const SUMMARY = word(
  'voordeel|you saved|you save|total saving|savings|économie|ersparnis|gespart|risparmi|ahorr|oszczędz|sparat|uštedi|number of items',
);
/** Cash rounding: neither goods nor a reduction, but part of what makes the total. */
export const ROUNDING = word(
  'rounding|rundung|zaokr|afronding|arrotond|arredond|redondeo|округл|закр[уг]|avrund|öresavr|pyöristys|arrondi',
);
/** What heads an order or says it was paid: "Order #A-10045", "Payment to Acme". */
export const HEADING =
  /^\s*(?:(?:order|invoice|bestellung|rechnung|заказ)\s*(?:no\.?|nr\.?|#|№)\s*[\w-]*\d|order\s+\d{3,}|payment to|you paid)/iu;
/** A row that repeats part of another one: "of which". */
export const OF_WHICH = word(
  'dont(?!\\p{L})|of which|davon|w tym|di cui|del cual|waarvan|в т\\.? ?ч|в том числе|inkl\\.|incl\\.',
);
/** Words that only measure: a "name" made of these and figures names nothing. */
export const UNITS =
  /(?<!\p{L})(?:kg|g|l|ml|cl|lb|oz|x|szt|шт|stk|st|pcs|pc|ks|db|kpl|kom|ea|qty|no|eur|pln|usd|gbp|chf|czk|huf|sek|nok|dkk|kzt|rub|грн|руб|лв|тг|ש"ח|יחידה|יח|[a-zа-яєא-ת])(?!\p{L})\.?/giu;
