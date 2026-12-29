import { add, sum } from "./ledger.mjs";
import { minorUnits } from "./currency.mjs";
import { newItem } from "./handover.mjs";

export const categories = ["Maintenance", "Repair", "Purchase", "Replacement", "Improvement", "Cleaning", "Insurance", "Administrative", "Other"];
export const statuses = ["New", "Approved", "In progress", "Completed", "Declined", "Cancelled"];
export const isOpen = r => statuses.slice(0, 3).includes(r.status);
export const waiting = r => r.conditional && !r.agreement;
export function deadline(r, today) {
  if (!isOpen(r) || waiting(r) || !r.due) return "";
  if (r.due < today) return "Overdue";
  return r.due <= add(today, 7) ? "Due soon" : "";
}
export function matchesWork(row, filters) {
  return ["property", "room", "tenant", "agreement", "category", "request"].every(k =>
    !filters[k] || row[k] === filters[k]);
}
export function viewingRequests(db, room, tenant) {
  return (db.requests || []).filter(r => room && r.room === room && !r.agreement &&
    (!r.tenant || r.tenant === tenant) && r.stage === "Viewing" && !["Cancelled", "Declined"].includes(r.status));
}

function updated(rows, row) {
  return rows.some(x => x.id === row.id) ? rows.map(x => x.id === row.id ? row : x) : [...rows, row];
}

function event(row, note, actor, details = {}) {
  return { ...row, timeline: [...(row.timeline || []), {
    at: Date.now(), actor, status: row.status, note, ...details,
  }] };
}

export function acceptViewing(db, agreement, ids, actor) {
  const eligible = viewingRequests(db, agreement.room, agreement.tenant);
  return { ...db, requests: db.requests.map(r => ids.includes(r.id) && eligible.includes(r)
    ? event({ ...r, agreement: agreement.id, tenant: agreement.tenant, conditional: false }, "", actor,
      { action: "Linked to agreement" }) : r) };
}

export function workRecord(db, kind, item, values, actor, today) {
  const { title, property, room = "", tenant = "", agreement = "", category, photos = [] } = values;
  const currency = db.properties.find(p => p.id === property)?.currency;
  const lease = db.agreements.find(a => a.id === agreement);
  if (!title?.trim() || !currency || !categories.includes(category) ||
      (room && !db.rooms.some(r => r.id === room && r.property === property)) ||
      (tenant && !db.tenants.some(t => t.id === tenant)) ||
      (agreement && (!lease || (room && lease.room !== room) || lease.tenant !== tenant ||
        !db.rooms.some(r => r.id === lease.room && r.property === property) || (lease.cancelled && item.agreement !== agreement))))
    throw Error("Check the property, room and tenant.");
  const row = { ...item, id: item.id || crypto.randomUUID(), created: item.created || Date.now(),
    title: title.trim(), property, currency, room, agreement, tenant, category, photos,
    responsibility: values.responsibility, description: values.description?.trim() || "" };
  const linked = db.expenses.filter(e => e.request === row.id);
  if (kind === "Request") {
    if (linked.some(e => e.property !== property || e.room !== room) ||
        (item.source && item.agreement !== agreement)) throw Error("This location is linked to existing records.");
    const { status, priority, due, assignee, stage, estimate, conditional, note } = values;
    const request = event({ ...row, status, priority, due, assignee, stage, contact: tenant || stage !== "Viewing" ? "" : values.contact?.trim(),
      estimate: estimate ? minorUnits(estimate.replace(/\.$/, ""), currency) : null,
      conditional: !!conditional && stage === "Viewing" && !agreement,
    }, note?.trim(), actor, { action: !item.id ? "Created" : item.status !== status ? "Status changed" : "Edited",
      photos: photos.length });
    return { ...db, requests: updated(db.requests, request) };
  }
  const request = db.requests.find(r => r.id === values.request);
  if (values.request && (!request || request.property !== property || request.room !== room))
    throw Error("Check the property, room and tenant.");
  const amount = minorUnits(String(values.amount).replace(/\.$/, ""), currency);
  const share = row.responsibility === "Tenant" ? amount :
    row.responsibility === "Shared" ? minorUnits(String(values.share).replace(/\.$/, ""), currency) : 0;
  if (!amount || (row.responsibility === "Shared" && (!share || share >= amount)))
    throw Error("Tenant share must be positive and less than the total.");
  const paid = values.paid ? values.date : "";
  if ((values.paid && !paid) || paid > today) throw Error("Check the payment date.");
  const expense = { ...row, amount, share, paid, supplier: values.supplier?.trim(), request: values.request || "",
    direct: row.responsibility === "Tenant" && !!values.direct, incurred: values.incurred, actor };
  const bill = activeBill(db, item);
  if (bill && (expense.direct || share !== bill.amount || agreement !== bill.shares[0].agreement))
    throw Error("Cancel the linked bill before changing the tenant share.");
  return { ...db, expenses: updated(db.expenses, expense),
    requests: !request ? db.requests : updated(db.requests, event(request, "", actor,
      { action: item.id ? "Expense updated" : "Expense added", amount, expense: expense.id })) };
}
export const activeBill = (db, expense) => expense.id && db.bills.find(b => b.expense === expense.id && !b.cancelled);
export function reimbursement(db, expense, agreement, due) {
  const a = db.agreements.find(x => x.id === agreement && !x.cancelled);
  if (!a || !due || !expense.share || expense.direct || activeBill(db, expense) ||
      (expense.agreement && expense.agreement !== agreement) ||
      (expense.tenant && expense.tenant !== a.tenant) || (expense.room && expense.room !== a.room) ||
      !db.rooms.some(r => r.id === a.room && r.property === expense.property))
    throw Error("Check the property, room and tenant.");
  const bill = { id: crypto.randomUUID(), property: expense.property, currency: expense.currency,
    kind: "Custom", label: expense.title, expense: expense.id, start: expense.incurred, end: expense.incurred,
    due, split: "Manual", amount: expense.share, shares: [{ agreement, amount: expense.share }] };
  return { ...db, bills: [...db.bills, bill], expenses: updated(db.expenses, {
    ...expense, agreement, tenant: a.tenant,
  }) };
}

export function inventoryPurchase(db, request, name, today, actor) {
  const a = db.agreements.find(a => a.id === request.agreement);
  if (!name.trim() || request.inventoryItem || !request.room || (a && (a.cancelled ||
      (a.end && a.end < today) || a.inventory?.some(i => i.check)))) throw Error("Check the property, room and tenant.");
  const key = a ? "inventory" : "inventoryTemplate";
  const table = a ? "agreements" : "rooms";
  const target = a || db.rooms.find(r => r.id === request.room);
  const item = { ...newItem(), name: name.trim(), condition: "New" };
  const saved = { ...db, [table]: updated(db[table], { ...target, [key]: [...(target[key] || []), item] }) };
  const linked = { ...request, inventoryItem: item.id };
  if (db.expenses.some(e => e.id === request.id)) return { ...saved, expenses: updated(db.expenses, linked) };
  return { ...saved, requests: updated(db.requests, event(linked, "", actor, { action: "Added to inventory" })) };
}

// Cash received and paid, in each property's original minor units. Deposits are held separately.
export function cashFlow(db, { property, room, from, to }) {
  const inPeriod = date => date && (!from || date >= from) && (!to || date <= to);
  const rows = db.properties.filter(p => (!property || p.id === property) &&
    (!room || db.rooms.some(r => r.property === p.id && r.id === room))).map(p => {
    const rooms = new Set(db.rooms.filter(r => r.property === p.id && (!room || room === r.id)).map(r => r.id));
    const leases = new Set(db.agreements.filter(a => rooms.has(a.room)).map(a => a.id));
    const receipts = db.entries.filter(e => !e.voided && leases.has(e.agreement) && inPeriod(e.date));
    const rent = sum(receipts.filter(e => e.kind === "Rent"));
    const bills = sum(receipts.filter(e => e.kind === "Bill"));
    const expenses = db.expenses.filter(e => e.property === p.id && !e.direct &&
      (!room || room === e.room) && inPeriod(e.paid));
    const spent = sum(expenses);
    return { property: p.id, currency: p.currency, rent, bills, spent, net: rent + bills - spent, expenses };
  });
  return rows;
}
