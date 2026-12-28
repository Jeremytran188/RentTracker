import { roomName, tr } from "./i18n.mjs";
import { minorUnits, scale } from "./currency.mjs";
import { add, advance, money, overlaps, sum } from "./ledger.mjs";

export function moveInBalance(agreement, accounts) {
  // Returning or applying a deposit later doesn't undo the original receipt.
  const received = sum(accounts.entries.filter(e =>
    e.agreement === agreement.id && e.kind === "Received" && !e.voided));
  const deposit = Math.max(0, (agreement.deposit || 0) - received);
  const rent = accounts.charges.find(c => c.type === "Rent" &&
    c.agreement === agreement.id && c.start === agreement.terms[0].start);
  return { deposit, rent, total: deposit + (rent?.left || 0) };
}

export function moveInEntries(agreement, accounts, { date, method }) {
  const { deposit, rent } = moveInBalance(agreement, accounts);
  if (!deposit || !rent?.left) throw Error("Records changed or access ended. Reload before saving.");
  const common = { agreement: agreement.id, currency: agreement.currency, date, method };
  const created = Date.now();
  return [
    { ...common, id: crypto.randomUUID(), created, kind: "Received", amount: deposit },
    { ...common, id: crypto.randomUUID(), created: created + 1, kind: "Rent", amount: rent.left, target: rent.id },
  ];
}

export function withoutProperty(db, id) {
  const rooms = new Set(db.rooms.filter(r => r.property === id).map(r => r.id));
  const agreements = new Set(db.agreements.filter(a => rooms.has(a.room)).map(a => a.id));
  return {
    ...db,
    properties: db.properties.filter(p => p.id !== id),
    rooms: db.rooms.filter(r => !rooms.has(r.id)),
    agreements: db.agreements.filter(a => !agreements.has(a.id)),
    bills: db.bills.filter(b => b.property !== id),
    entries: db.entries.filter(e => !agreements.has(e.agreement)),
  };
}

export function agreementStatus(a, today) {
  if (a.start > today) return "Upcoming";
  if (a.end && a.end < today) return "Ended";
  return a.end && a.end <= add(today, 30) ? "Ending soon" : "Active";
}

export function depositState(a, held, today, hasActivity = false) {
  if (!a.deposit && !held && !hasActivity) return { missing: 0, status: "No deposit required" };
  const ended = a.end && a.end < today;
  const missing = ended ? 0 : Math.max(0, a.deposit - held);
  const status = ended ? (held ? "Return pending" : "Settled")
    : missing ? (held ? "Partial" : "Missing")
    : held ? "Fully held" : "Settled";
  return { missing, status };
}

export function settlement(a, held, today, fields) {
  if (!held || !a.end || a.end >= today) throw Error("Select an ended agreement with a deposit balance.");
  const deduction = minorUnits(fields.deduction || "0", a.currency);
  if (deduction > held) throw Error("The deduction exceeds the held balance.");
  if (deduction && !fields.reason?.trim()) throw Error("Enter a deduction reason.");
  const refund = held - deduction;
  if (refund && !fields.method) throw Error("Choose how the refund was paid.");
  const base = { agreement: a.id, date: today, reference: fields.reference || "" };
  return [
    deduction && { ...base, kind: "Deducted", amount: deduction, note: fields.reason.trim() },
    refund && { ...base, kind: "Returned", amount: refund, method: fields.method },
  ].filter(Boolean);
}

export function paymentWindow(c, today) {
  if (!c.left) return "";
  if (c.due < today) return "Overdue";
  if (c.due === today) return "Due today";
  return c.due <= add(today, 7) ? "Next 7 days" : "";
}

export function matchesWindow(charge, today, window) {
  if (!window) return true;
  const bucket = paymentWindow(charge, today);
  if (window === "Week") return !!bucket;
  if (window === "UpcomingRent") return bucket === "Due today" || bucket === "Next 7 days";
  return bucket === window;
}

// Due dates and receipt dates have independent ranges. Keep the same rental scope.
export function switchPaymentTab(filters, view) {
  if ((view === "history") === (filters.view === "history")) return filters;
  const { from, to, custom, window, otherPeriod, receipt, ...shared } = filters;
  return { ...shared, view, ...otherPeriod, otherPeriod: { from, to, custom, window } };
}

export function billStatus(shares, today) {
  const left = sum(shares, "left");
  if (!left) return "Paid";
  if (shares[0].due < today) return "Overdue";
  return left < sum(shares) ? "Partially paid" : "Unpaid";
}

export function billDefaults(bill, duplicate = false) {
  const v = { property: bill.property, kind: bill.kind, label: bill.label,
    split: bill.split || "Manual", amount: bill.amount / scale(bill.currency) };
  for (const key of ["start", "end", "due"]) {
    v[key] = duplicate ? advance(bill[key], "Monthly", 1) : bill[key];
  }
  if (duplicate && add(bill.end, 1).endsWith("-01")) {
    v.end = add(advance(add(bill.end, 1), "Monthly", 1), -1);
  }
  for (const s of bill.shares) {
    v["share" + s.agreement] = true;
    v["part" + s.agreement] = s.amount / scale(bill.currency);
  }
  return v;
}

export function checkBillChange(bill, entries) {
  if (bill.cancelled) throw Error("This bill was cancelled.");
  if (entries.some(e => !e.voided && e.target?.startsWith(bill.id + ":"))) {
    throw Error("Void linked payments and deposit applications before changing this bill.");
  }
}

// Weight by inclusive occupied days. Assign spare minor units to the largest remainders.
export function occupancyShares(total, agreements, start, end) {
  if (!agreements.length) throw Error("Select participants.");
  const rows = agreements.map(a => {
    const first = a.start > start ? a.start : start;
    const last = a.end && a.end < end ? a.end : end;
    const days = (Date.parse(last) - Date.parse(first)) / 86400000 + 1;
    if (!(days > 0)) throw Error("Check the billing dates against the agreement.");
    return { agreement: a.id, days };
  });
  const weight = BigInt(sum(rows, "days"));
  const scaled = row => BigInt(total) * BigInt(row.days);
  for (const row of rows) row.amount = Number(scaled(row) / weight);
  const ranked = [...rows].sort((a,b) => Number(scaled(b) % weight - scaled(a) % weight));
  for (let i = 0, spare = total - sum(rows); i < spare; i++) ranked[i].amount++;
  if (rows.some(r => !r.amount)) throw Error(agreements[0]?.currency && agreements[0].currency !== "USD" ? "Each share must be positive." : "Each share must be at least one cent.");
  return rows;
}

export function allocationSummary(entry) {
  const lines = entry.allocations.map(a => tr("Rent from") + " " + a.period + " · " + money(a.amount, entry.currency));
  if (entry.credit) lines.push(tr("Advance credit") + " · " + money(entry.credit, entry.currency));
  return lines;
}

export function validateRoom(rooms, room) {
  const normalize = name => name.trim().replace(/\s+/g, " ").toLowerCase();
  if (rooms.some(r => r.id !== room.id && r.property === room.property &&
      (normalize(r.name) === normalize(room.name) || normalize(roomName(r)) === normalize(roomName(room))))) {
    throw Error("This property already has a room with that name. Check archived rooms too.");
  }
}

export function roomOptions(db, property, start, end) {
  const conflicts = new Set(db.agreements
    .filter(a => overlaps(a, { start, end })).map(a => a.room));
  return db.rooms.filter(r => r.property === property && !r.archived)
    .map(r => [r.id, roomName(r) + (conflicts.has(r.id) ? " " + tr("(unavailable)") : ""), conflicts.has(r.id)]);
}
