import { money } from "./currency.mjs";
import { tr } from "./i18n.mjs";
export const tables = [
  "properties",
  "rooms",
  "tenants",
  "agreements",
  "bills",
  "entries",
];
export const empty = () => Object.fromEntries(tables.map((k) => [k, []]));
export const types = ["Electricity", "Water", "Gas", "Wi-Fi", "Custom"];
export const frequencies = ["Weekly", "Fortnightly", "Monthly", "Quarterly"];
export { money, minorUnits as cents } from "./currency.mjs";
export const iso = (d) => d.toISOString().slice(0, 10);
export const add = (s, n) => iso(new Date(Date.parse(s) + 86400000 * n));
export function advance(s, f, n) {
  if (f === "Weekly" || f === "Fortnightly")
    return add(s, n * (f === "Weekly" ? 7 : 14));
  const d = new Date(s),
    day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + n * (f === "Monthly" ? 1 : 3) + 1, 0);
  d.setUTCDate(Math.min(day, d.getUTCDate()));
  return iso(d);
}
export const sum = (xs, key = "amount") => xs.reduce((v, x) => v + x[key], 0);
export const active = (a, date) => !a.cancelled && a.start <= date && (!a.end || a.end >= date);
export const overlaps = (a, b) =>
  !a.cancelled && !b.cancelled && (!a.end || a.end >= b.start) && (!b.end || b.end >= a.start);
export function schedule(a, horizon) {
  if (a.cancelled) return [];
  const rows = [];
  a.terms.forEach((t, i) => {
    const limit = a.terms[i + 1] ? add(a.terms[i + 1].start, -1) : a.end;
    for (let n = 0; ; n++) {
      const start = advance(t.start, t.frequency, n),
        due = advance(t.due, t.frequency, n);
      if ((limit && start > limit) || (start > horizon && due > horizon)) break;
      const next = advance(t.start, t.frequency, n + 1),
        full = add(next, -1);
      const end = limit && limit < full ? limit : full;
      const days = (Date.parse(next) - Date.parse(start)) / 86400000;
      const used = (Date.parse(end) - Date.parse(start)) / 86400000 + 1;
      const prorated = Math.round((t.amount * used) / days);
      const override = end === a.end && a.override != null;
      rows.push({
        id: a.id + ":" + start,
        agreement: a.id,
        type: "Rent",
        currency: a.currency || "USD",
        start,
        end,
        due,
        amount: override ? a.override : prorated,
        calculation:
          used !== days || override
            ? money(t.amount, a.currency) +
              " × " +
              used +
              "/" +
              days +
              " = " +
              money(prorated, a.currency) +
              (override ? " " + tr("(adjusted)") : "")
            : "",
      });
    }
  });
  return rows;
}
export function split(total, shares) {
  if (!shares.length) throw Error("Select participants.");
  const amounts = shares.map((s, i) => ({
    ...s,
    amount:
      s.amount ??
      Math.floor(total / shares.length) + (i < total % shares.length ? 1 : 0),
  }));
  if (amounts.some((s) => s.amount <= 0) || sum(amounts) !== total)
    throw Error("Positive shares must add up to the total.");
  return amounts;
}
// A refund hands back money from the latest unassigned rent payments. Reserving it before
// allocation stops rent that falls due later from claiming the same money again.
function refunds(entries) {
  const reserved = new Map();
  for (const refund of entries) {
    if (refund.voided || refund.kind !== "Refund") continue;
    let left = refund.amount;
    for (const e of entries.toReversed()) {
      if (!left) break;
      if (e.agreement !== refund.agreement || e.voided || e.kind !== "Rent" || e.target || e.date > refund.date) continue;
      const amount = Math.min(left, e.amount - (reserved.get(e) || 0));
      reserved.set(e, (reserved.get(e) || 0) + amount);
      left -= amount;
    }
    if (left) throw Error("The refund exceeds the advance credit. Check dates and amounts.");
  }
  return reserved;
}
export function ledger(db, horizon) {
  // A date filter must never hide a charge that already has a payment.
  const through = {};
  for (const e of db.entries) {
    if (e.voided || !e.target?.startsWith(e.agreement + ":")) continue;
    const start = e.target.split(":")[1];
    if (start > (through[e.agreement] || horizon)) through[e.agreement] = start;
  }
  const units = new Map(db.agreements.map(a => [a.id, a.currency || "USD"]));
  const charges = db.agreements.flatMap((a) =>
    schedule(a, through[a.id] || horizon),
  );
  for (const b of db.bills) {
    if (b.cancelled) continue;
    for (const s of b.shares) {
      if (b.currency && b.currency !== units.get(s.agreement)) throw Error("Currency mismatch.");
      charges.push({
        ...b,
        ...s,
        currency: units.get(s.agreement),
        id: b.id + ":" + s.agreement,
        type: "Bill",
        billId: b.id,
        label: b.label || b.kind,
        customLabel: !!b.label,
      });
    }
  }
  charges.sort(
    (a, b) => a.due.localeCompare(b.due) || a.id.localeCompare(b.id),
  );
  charges.forEach((c) => (c.left = c.amount));
  const held = {},
    credits = {},
    entries = [];
  for (const a of db.agreements) held[a.id] = credits[a.id] = 0;
  const dated = [...db.entries].sort(
    (a, b) => a.date.localeCompare(b.date) || a.created - b.created,
  );
  const refunded = refunds(dated);
  for (const e of dated) {
    const currency = units.get(e.agreement);
    if (e.currency && e.currency !== currency) throw Error("Currency mismatch.");
    const row = { ...e, currency, allocations: [] };
    entries.push(row);
    if (e.voided) continue;
    const id = e.agreement;
    if (e.kind === "Received") held[id] += e.amount;
    if (["Returned", "Deducted", "Applied"].includes(e.kind))
      held[id] -= e.amount;
    if (held[id] < 0)
      throw Error(
        "Deposit balance would be negative. Check dates and amounts.",
      );
    if (!["Rent", "Bill", "Applied"].includes(e.kind)) continue;
    let left = e.amount - (refunded.get(e) || 0);
    for (const c of charges) {
      if (!left) break;
      if (
        c.agreement !== id ||
        !c.left ||
        (e.target ? c.id !== e.target : c.type !== "Rent")
      )
        continue;
      const amount = Math.min(left, c.left);
      row.allocations.push({
        charge: c.id,
        period: c.start,
        type: c.type,
        amount,
      });
      left -= amount;
      c.left -= amount;
    }
    if (left && e.target)
      throw Error(
        "Payment exceeds the selected balance or its charge was removed. Check existing entries.",
      );
    credits[id] += left;
    row.credit = left;
  }
  return { charges, held, credits, entries: entries.reverse() };
}
