import { add } from "./ledger.mjs";
import { decimal, scale } from "./currency.mjs";
import { tr } from "./i18n.mjs";

// Keep decimal quotes as integer ratios until rounding each converted line.
function ratio(value) {
  const [digits, exponent = 0] = String(value).split("e");
  const [whole, fraction = ""] = digits.split(".");
  const power = fraction.length - Number(exponent);
  return [BigInt(whole + fraction) * 10n ** BigInt(Math.max(-power, 0)), 10n ** BigInt(Math.max(power, 0))];
}

function price(row, target, date, rates) {
  if (row.currency === target) return { date, rate: 1, source: "Original", convert: n => n };
  const fx = row.fx?.currency === target ? row.fx : null;
  const original = scale(row.currency), output = scale(target);
  if (Number.isSafeInteger(fx?.actual) && fx.actual > 0) {
    return { date, source: "Actual amount", rate: fx.actual / row.amount * original / output,
      convert: () => fx.actual };
  }
  let base = 1, quote = fx?.rate;
  if (!quote) {
    // Both legs must be from the same date. Never use a later observation.
    for (let i = 0; i <= 7; i++) {
      const day = add(date, -i);
      base = row.currency === "USD" ? 1 : rates.get(day + row.currency);
      quote = target === "USD" ? 1 : rates.get(day + target);
      if (base && quote) {
        date = day;
        break;
      }
    }
  }
  if (![base, quote].every(n => Number.isFinite(n) && n > 0)) return null;
  const [a, b] = ratio(quote), [c, d] = ratio(base);
  const numerator = a * d * BigInt(output), denominator = b * c * BigInt(original);
  return {
    date, rate: quote / base, source: fx ? "Manual rate" : "Frankfurter",
    convert: n => Number((BigInt(n) * numerator + denominator / 2n) / denominator),
  };
}

export function rateQueries(lines, target) {
  if (!target) return [];
  const days = new Map();
  for (const { row, date } of lines) {
    if (row.currency === target || row.fx?.currency === target) continue;
    if (!days.has(date)) days.set(date, new Set());
    for (const code of [row.currency, target]) if (code !== "USD") days.get(date).add(code);
  }
  const ranges = [];
  for (const day of [...days.keys()].sort()) {
    if (!ranges.length || day > add(ranges.at(-1).from, 91))
      ranges.push({ from: day, units: new Set() });
    const range = ranges.at(-1);
    range.to = day;
    for (const unit of days.get(day)) range.units.add(unit);
  }
  return ranges.flatMap(({ from, to, units }) => {
    const quotes = [...units].sort(), queries = [];
    while (quotes.length)
      queries.push(new URLSearchParams({ from, to, quotes: quotes.splice(0, 10).join(",") }).toString());
    return queries;
  });
}

export function reportLines({ charges = [], balances = [], receipts = [], expenses = [], current = [], asOf }) {
  return [
    ...charges.filter(c => c.type === "Rent").map(row => ({
      row, date: row.due > asOf ? asOf : row.due, group: "charges",
      values: { amount: row.amount, covered: row.amount - row.left },
    })),
    ...balances.map(row => ({ row, date: asOf, group: "balances", values: { left: row.left } })),
    ...receipts.map(row => ({ row, date: row.date, group: "receipts", values: { amount: row.amount } })),
    ...expenses.map(row => ({ row, date: row.paid, group: "expenses", values: { amount: row.amount } })),
    ...current.filter(row => row.prepaid || row.credit || row.held).map(row => ({
      row, date: asOf, group: "current", values: { prepaid: row.prepaid ?? 0, credit: row.credit, held: row.held },
    })),
  ];
}

export function convertReport(lines, target, rates) {
  const output = { charges: [], balances: [], receipts: [], expenses: [], current: [] };
  const observations = new Map(), missing = new Set();
  for (const { row, date, group, values } of lines) {
    const info = price(row, target, date, rates);
    const record = { ...row, currency: target, original: row };
    if (info) {
      for (const [field, value] of Object.entries(values)) record[field] = info.convert(value);
      if (group === "charges") record.left = record.amount - record.covered;
      record.conversion = { date: info.date, source: info.source, rate: info.rate, requested: date, from: row.currency };
      if (target !== row.currency) observations.set(JSON.stringify(record.conversion), record.conversion);
    }
    if (!info || Object.keys(values).some(k => !Number.isSafeInteger(record[k])))
      missing.add(row.currency + " → " + target + " · " + date);
    output[group].push(record);
  }
  // A partially priced portfolio must never appear as a full total.
  return { data: missing.size ? null : output, missing: [...missing],
    observations: [...observations.values()].sort((a,b) => b.requested.localeCompare(a.requested)) };
}

export const conversionHeaders = () => ["Converted amount", "Reporting currency", "Exchange rate", "Rate date", "Source"].map(s => tr(s));
export function conversionCells(record, field) {
  const { currency, conversion: { date, source, rate } } = record;
  return [decimal(record[field], currency), currency, rate, date, tr(source)];
}
