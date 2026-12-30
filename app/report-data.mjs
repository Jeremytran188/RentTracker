import { conversionHeaders, conversionCells } from "./exchange.mjs";
import { decimal } from "./currency.mjs";
import { tr, locale, calendarDate, chargeName, roomName } from "./i18n.mjs";
import { add, advance, ledger } from "./ledger.mjs";
import { dayGap } from "./dashboard-data.mjs";
import { cashFlow, collectedRent, landlordCost, signedAmount } from "./cash-flow.mjs";

export function todayBalances(agreements, { charges, credits, held }, today) {
  const rows = new Map(agreements.map(({ id, currency }) => [id, {
    currency, prepaid: 0, credit: credits[id], held: held[id],
  }]));
  for (const charge of charges) {
    if (charge.type !== "Rent" || charge.due <= today) continue;
    const row = rows.get(charge.agreement);
    if (row) row.prepaid += charge.amount - charge.left;
  }
  return [...rows.values()];
}

export function reportTotals(tab, units, { charges, receipts, expenses = [], balances, current, previous = [], asOf }) {
  const totals = new Map(units.map(currency => [currency, {
    currency, received: 0, billsReceived: 0, other: 0, kept: 0, spent: 0, net: 0, previous: 0, expected: 0, covered: 0, unpaid: 0, later: 0, laterDue: "", prepaid: 0, credit: 0, held: 0,
    overdue: 0, due: 0, bills: 0, outstanding: 0,
  }]));
  if (tab === "Today") {
    for (const row of current) {
      const total = totals.get(row.currency);
      total.prepaid += row.prepaid ?? 0;
      total.credit += row.credit;
      total.held += row.held;
    }
  } else if (tab === "Income") {
    for (const [currency, flow] of cashFlow(receipts, expenses, row => row.currency)) {
      Object.assign(totals.get(currency), { received: flow.rent, billsReceived: flow.bills, other: flow.other,
        kept: flow.deposits, spent: flow.expenses, net: flow.net });
    }
    for (const [currency, { rent }] of cashFlow(previous, [], row => row.currency)) totals.get(currency).previous = rent;
    for (const row of charges) {
      const total = totals.get(row.currency);
      // Rent that isn't due yet would make a period in progress look badly collected.
      if (row.due > asOf) {
        total.later += row.left;
        if (row.left && row.due > total.laterDue) total.laterDue = row.due;
        continue;
      }
      total.expected += row.amount;
      total.covered += row.amount - row.left;
    }
    for (const row of totals.values()) {
      row.unpaid = row.expected - row.covered;
      row.rate = row.expected ? row.covered / row.expected : null;
      row.change = row.previous ? (row.received - row.previous) / row.previous : null;
    }
  } else {
    for (const row of balances) {
      const total = totals.get(row.currency);
      const key = row.type === "Bill" ? "bills" : row.due === asOf ? "due" : "overdue";
      total[key] += row.left;
      total.outstanding += row.left;
    }
  }
  const rows = [...totals.values()];
  // A nonzero original balance can round to zero in the reporting currency.
  if (tab === "Today") return current.some(row => row.original)
    ? rows : rows.filter(row => row.prepaid || row.credit || row.held);
  if (tab === "Income" || rows.length === 1) return rows;
  return rows.filter(row => row.outstanding);
}

// Leases and expenses can use a different currency from their property.
export function currencyProperties(rows, currency, index, names) {
  const ids = new Set(rows.filter(row => row.currency === currency)
    .map(row => row.property || index[row.room]?.property || row.id));
  return Array.from(ids, id => names[id]).sort((a, b) => a.localeCompare(b));
}

export function agingTotals(balances, asOf) {
  const buckets = [0, 0, 0];
  for (const row of balances) {
    const days = dayGap(row.due, asOf);
    if (days > 0) buckets[days <= 7 ? 0 : days <= 30 ? 1 : 2] += row.left;
  }
  return buckets;
}

export function previousPeriod({ from, to }, asOf) {
  if (!from || !to || from > to || from > asOf) return null;
  const end = add(from, -1);
  // A period in progress is compared with the same days of the previous one, not with all of it.
  const partial = asOf < to;
  // Compare whole calendar months even when the months have different lengths.
  if (from.endsWith("-01") && add(to, 1).endsWith("-01")) {
    const months = monthNumber(to) - monthNumber(from) + 1;
    return { from: advance(from, "Monthly", -months),
      to: partial ? advance(asOf, "Monthly", -months) : end };
  }
  const start = add(end, -dayGap(from, to));
  return { from: start, to: partial ? add(start, dayGap(from, asOf)) : end };
}

export function periods(today) {
  const month = today.slice(0, 7) + "-01";
  return {
    "All dates": { from: "", to: "" },
    "This month": { from: month, to: add(advance(month, "Monthly", 1), -1) },
    "Last month": { from: advance(month, "Monthly", -1), to: add(month, -1) },
    "This year": { from: today.slice(0, 4) + "-01-01", to: today.slice(0, 4) + "-12-31" },
    "Last 12 months": { from: advance(month, "Monthly", -11), to: today },
  };
}

export function cutoff(filters, today) {
  const end = filters.asOf || filters.to;
  return end && end < today ? end : today;
}

export function snapshot(db, horizon, asOf) {
  // Replay earlier payments too, since they may cover charges in this period.
  return ledger({ ...db, entries: db.entries.filter(e => e.date <= asOf) }, horizon);
}

export function outstanding(charges, asOf) {
  return charges.filter(c => c.left > 0 && c.due <= asOf);
}

export function balanceRows(charges, index, asOf, converted) {
  return [
    [...["Property", "Room", "Tenant", "Due date", "Type", "Charge", "Paid", "Outstanding", "As of", "Currency"].map(label => tr(label)),
      ...(converted ? conversionHeaders() : [])],
    ...charges.map((c, i) => {
      const a = index[c.agreement];
      const room = index[a.room];
      return [index[room.property].name, roomName(room), index[a.tenant].name, c.due,
        chargeName(c), ...[c.amount, c.amount - c.left, c.left].map(n => decimal(n, c.currency)), asOf, c.currency,
        ...(converted ? conversionCells(converted[i], "left") : [])];
    }),
  ];
}

const noFlow = { received: 0, rent: 0, bills: 0, other: 0, deposits: 0, expenses: 0, net: 0 };

function monthNumber(date) {
  return Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
}

// A monthly line has only one point when the user selects a single month.
function dailyReceipts(receipts, from, through) {
  const payments = new Map();
  for (const row of receipts) {
    if (collectedRent(row)) payments.set(row.date, (payments.get(row.date) || 0) + signedAmount(row));
  }
  let received = 0;
  return Array.from({ length: dayGap(from, through) + 1 }, (_, i) => {
    const id = add(from, i);
    received += payments.get(id) || 0;
    return { id, label: calendarDate(id), shortLabel: Number(id.slice(-2)), received };
  });
}

export function reportData({ charges, receipts, expenses = [], index, today, filters, balances = outstanding(charges, today) }, offset = 0) {
  const tenants = new Map();
  const months = new Map();
  const month = (date) => {
    const id = monthNumber(date);
    if (!months.has(id)) months.set(id, { expected: 0, collected: 0, ...noFlow });
    return months.get(id);
  };
  for (const c of charges) {
    if (c.type === "Rent") {
      const row = month(c.due);
      row.expected += c.amount;
      row.collected += c.amount - c.left;
    }
  }
  for (const c of balances) {
    const { tenant } = index[c.agreement];
    tenants.set(tenant, (tenants.get(tenant) || 0) + c.left);
  }
  for (const [id, flow] of cashFlow(receipts, expenses, row => (row.paid || row.date).slice(0, 7)))
    Object.assign(month(id), flow, { received: flow.rent });
  const properties = Array.from(
    cashFlow(receipts, expenses, row => row.property || index[index[row.agreement].room].property),
    ([id, flow]) => ({ id, name: index[id].name, ...flow }),
  ).sort((a, b) => b.net - a.net);
  const spent = new Map();
  for (const e of expenses) if (landlordCost(e)) spent.set(e.category, (spent.get(e.category) || 0) + e.amount);
  const categories = Array.from(spent, ([id, amount]) => ({ id, name: tr(id), amount })).sort((a, b) => b.amount - a.amount);
  const ranked = (totals) => Array.from(totals, ([id, amount]) => ({
    id, amount, name: index[id].name,
  })).sort((a, b) => b.amount - a.amount);

  // Omit projected months by default. Explicit date filters can include future dues.
  const through = cutoff(filters, today);
  const end = filters.from > through && !filters.to
    ? Math.max(monthNumber(filters.from), ...months.keys())
    : monthNumber(filters.to || through);
  const start = filters.from ? monthNumber(filters.from) : Math.min(end, ...months.keys());
  const last = end - offset;
  const first = Math.max(start, last - 11);
  const rows = [];
  for (let id = first; id <= last; id++) {
    rows.push({
      id,
      shortLabel: new Date(Date.UTC(Math.floor(id / 12), id % 12, 1))
        .toLocaleDateString(locale(), { month: "short", timeZone: "UTC" }),
      label: new Date(Date.UTC(Math.floor(id / 12), id % 12, 1))
        .toLocaleDateString(locale(), { month: "short", year: "numeric", timeZone: "UTC" }),
      expected: 0, collected: 0, ...noFlow, ...months.get(id),
    });
  }
  const { from, to } = filters;
  const daily = from && to && from <= through && from <= to && start === end
    ? dailyReceipts(receipts, from, to < through ? to : through) : null;
  return { rows, daily, earlier: first > start, tenants: ranked(tenants), properties, categories };
}
