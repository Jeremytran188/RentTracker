import { locale } from "./i18n.mjs";

export const currencies = Intl.supportedValuesOf("currency");
const precision = new Map();
export function digits(currency = "USD") {
  if (!precision.has(currency)) precision.set(currency,
    new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits);
  return precision.get(currency);
}
export const scale = currency => 10 ** digits(currency);
export const decimal = (n, currency) => (n / scale(currency)).toFixed(digits(currency));

export function minorUnits(value, currency = "USD") {
  const parts = /^(\d{1,9})(?:\.(\d+))?$/.exec(String(value));
  const places = digits(currency);
  if (!parts || (parts[2] || "").length > places)
    throw Error("Check the decimal places for this currency.");
  return Number(parts[1] + (parts[2] || "").padEnd(places, "0"));
}

const formats = new Map();
export function money(n, currency = "USD", language = locale(), currencyDisplay = "code") {
  const key = language + currency + currencyDisplay;
  if (!formats.has(key)) formats.set(key, new Intl.NumberFormat(language, {
    style: "currency", currency, currencyDisplay,
  }));
  return formats.get(key).format(n / scale(currency));
}

export function codes(rows) {
  return [...new Set(rows.map(r => r.currency || "USD"))].sort();
}

export function currencyTotals(rows, field, scope) {
  const totals = new Map();
  for (const row of rows) {
    const code = row.currency || "USD";
    totals.set(code, (totals.get(code) || 0) + row[field]);
  }
  return codes(scope).map(currency => ({ currency, amount: totals.get(currency) || 0 }));
}

export function groupedMoney(rows, field = "amount", scope = rows) {
  return currencyTotals(rows, field, scope).map(r => money(r.amount, r.currency)).join(" · ") || "—";
}

// Old portfolios were recorded exclusively in USD. Materialize the code on
// the next ordinary save, without changing amounts or the owner's revision.
export function withCurrencies(db) {
  const properties = db.properties.map(p => p.currency ? p : { ...p, currency: "USD" });
  const units = new Map(properties.map(p => [p.id, p.currency]));
  const rooms = new Map(db.rooms.map(r => [r.id, units.get(r.property)]));
  const agreements = db.agreements.map(a => a.currency ? a : { ...a, currency: rooms.get(a.room) });
  const rentals = new Map(agreements.map(a => [a.id, a.currency]));
  return { requests: [], expenses: [], ...db, properties, agreements,
    bills: db.bills.map(b => b.currency ? b : { ...b, currency: units.get(b.property) }),
    entries: db.entries.map(e => e.currency ? e : { ...e, currency: rentals.get(e.agreement) }),
  };
}

export function currencyLocked(db, id) {
  const rooms = new Set(db.rooms.filter(r => r.property === id).map(r => r.id));
  return db.agreements.some(a => rooms.has(a.room)) || db.bills.some(b => b.property === id) ||
    [...(db.requests || []), ...(db.expenses || [])].some(r => r.property === id);
}

// Country is an optional suggestion. Leases may use a different currency.
export const countryCurrencies = Object.fromEntries((
  "USD:US,EC,SV,PA,PR,TL,FM,MH,PW,GU,VI,AS,MP,TC,VG " +
  "EUR:AT,BE,BG,HR,CY,EE,FI,FR,DE,GR,IE,IT,LV,LT,LU,MT,NL,PT,SK,SI,ES,AD,MC,SM,VA,ME,XK,RE,GP,GF,MQ,YT,AX,BL,MF,PM " +
  "AUD:AU,KI,NR,TV,CX,CC,NF NZD:NZ,CK,NU,TK,PN GBP:GB,IM,JE,GG CHF:CH,LI " +
  "XAF:CM,CF,TD,CG,GQ,GA XOF:BJ,BF,CI,GW,ML,NE,SN,TG XPF:PF,NC,WF XCD:AG,DM,GD,KN,LC,VC,AI,MS " +
  "AED:AE AFN:AF ALL:AL AMD:AM AOA:AO ARS:AR AWG:AW AZN:AZ BAM:BA BBD:BB BDT:BD BHD:BH BIF:BI BMD:BM BND:BN BOB:BO BRL:BR BSD:BS BTN:BT BWP:BW BYN:BY BZD:BZ " +
  "CAD:CA CDF:CD CLP:CL CNY:CN COP:CO CRC:CR CUP:CU CVE:CV CZK:CZ DJF:DJ DKK:DK,FO,GL DOP:DO DZD:DZ EGP:EG ERN:ER ETB:ET FJD:FJ FKP:FK " +
  "GEL:GE GHS:GH GIP:GI GMD:GM GNF:GN GTQ:GT GYD:GY HKD:HK HNL:HN HTG:HT HUF:HU IDR:ID ILS:IL,PS INR:IN IQD:IQ IRR:IR ISK:IS JMD:JM JOD:JO JPY:JP " +
  "KES:KE KGS:KG KHR:KH KMF:KM KPW:KP KRW:KR KWD:KW KYD:KY KZT:KZ LAK:LA LBP:LB LKR:LK LRD:LR LSL:LS LYD:LY MAD:MA,EH MDL:MD MGA:MG MKD:MK MMK:MM MNT:MN MOP:MO MRU:MR MUR:MU MVR:MV MWK:MW MXN:MX MYR:MY MZN:MZ " +
  "NAD:NA NGN:NG NIO:NI NOK:NO,SJ NPR:NP OMR:OM PEN:PE PGK:PG PHP:PH PKR:PK PLN:PL PYG:PY QAR:QA RON:RO RSD:RS RUB:RU RWF:RW " +
  "SAR:SA SBD:SB SCR:SC SDG:SD SEK:SE SGD:SG SHP:SH SLE:SL SOS:SO SRD:SR SSP:SS STN:ST SYP:SY SZL:SZ THB:TH TJS:TJ TMT:TM TND:TN TOP:TO TRY:TR TTD:TT TWD:TW TZS:TZ UAH:UA UGX:UG UYU:UY UZS:UZ VES:VE VND:VN VUV:VU WST:WS XCG:CW,SX YER:YE ZAR:ZA ZMW:ZM ZWG:ZW"
).split(" ").flatMap(group => {
  const [currency, countries] = group.split(":");
  return countries.split(",").map(country => [country, currency]);
}));

export function choices(type = "currency") {
  const labels = new Intl.DisplayNames(locale(), { type });
  if (type === "currency") return currencies.map(c => [c, c + " — " + labels.of(c)]);
  return Object.keys(countryCurrencies).map(c => [c, labels.of(c)])
    .sort((a, b) => a[1].localeCompare(b[1], locale()));
}
