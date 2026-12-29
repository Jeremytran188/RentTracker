import { add, advance, sum } from "./ledger.mjs";
import { decimal, minorUnits } from "./currency.mjs";
import { newItem } from "./handover.mjs";
import { landlordCost } from "./cash-flow.mjs";

export const categories = ["Maintenance", "Repair", "Purchase", "Replacement", "Improvement", "Cleaning", "Insurance", "Administrative", "Other"];
export const expenseCategories = [...categories.slice(0, -1), "Utilities", "Tax", "Mortgage", "Management fees", "Other"];
export const repeats = ["Monthly", "Quarterly", "Yearly"];
export const statuses = ["New", "Approved", "In progress", "Completed", "Declined", "Cancelled"];
export const isOpen = r => statuses.slice(0, 3).includes(r.status);
export const waiting = r => r.conditional && !r.agreement;
export function deadline(r, today) {
  if (!isOpen(r) || waiting(r) || !r.due) return "";
  if (r.due < today) return "Overdue";
  return r.due <= add(today, 7) ? "Due soon" : "";
}
export function matchesWork(row, filters) {
  return ["property", "room", "tenant", "agreement", "category", "request", "currency"].every(k =>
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

// Payments are voided and re-entered. Expenses can be edited, so keep each change on the
// record itself. The database only accepts portfolio activity for rental tables.
const tracked = ["title", "amount", "share", "paid", "due", "incurred", "category", "supplier", "responsibility",
  "direct", "property", "room", "tenant", "agreement", "repeat", "description", "photos"];
function trackedValue(row, key) {
  const value = row[key];
  if (!value || value.length === 0) return "";
  // Moving an expense to another property can change its currency, so store both together.
  if (key === "amount" || key === "share") return decimal(value, row.currency) + " " + row.currency;
  return key === "photos" ? JSON.stringify(value) : value;
}
function logExpense(before, after, action, actor) {
  const changes = !before.id ? [] : tracked.map(k => [k, trackedValue(before, k), trackedValue(after, k)])
    .filter(([, from, to]) => from !== to)
    .map(change => ["description", "photos"].includes(change[0]) ? [change[0]] : change);
  if (action === "Edited" && !changes.length) return after;
  return { ...after, history: [...(before.history || []), { at: Date.now(), actor, action, ...(changes.length && { changes }) }] };
}

export function expenseStatus(e, today) {
  if (e.voided) return "Voided";
  if (e.paid) return "Paid";
  if (e.due && e.due < today) return "Overdue";
  return e.due && e.due <= add(today, 7) ? "Due soon" : "Unpaid";
}
export const matchesExpense = (e, status, today) => !status || expenseStatus(e, today) === status ||
  (status === "Unpaid" && !e.voided && !e.paid);

export function expenseTotals(rows) {
  const open = rows.filter(e => !e.voided);
  return { paid: open.filter(landlordCost), unpaid: open.filter(e => !e.direct && !e.paid), direct: open.filter(e => e.direct) };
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
  if (item.voided) throw Error("This expense was voided.");
  if (!title?.trim() || !currency || !(kind === "Request" ? categories : expenseCategories).includes(category) ||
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
  const provided = values.bill && db.bills.find(b => b.id === values.bill);
  if (values.bill && provided?.property !== property) throw Error("Check the property, room and tenant.");
  if (provided && !item.id && providerExpense(db, provided)) throw Error("This bill already has a provider expense.");
  const repeat = repeats.includes(values.repeat) ? values.repeat : "";
  const expense = logExpense(item, { ...row, amount, share, paid, supplier: values.supplier?.trim(), request: values.request || "",
    direct: row.responsibility === "Tenant" && !!values.direct, incurred: values.incurred, actor,
    due: values.due || "", bill: values.bill || "", repeat, occurrence: values.occurrence || "",
    series: values.series || (repeat ? row.id : ""),
  }, item.id ? "Edited" : "Created", actor);
  const bill = activeBill(db, item);
  if (bill && (expense.direct || share !== bill.amount || agreement !== bill.shares[0].agreement))
    throw Error("Cancel the linked bill before changing the tenant share.");
  return { ...db, expenses: updated(db.expenses, expense),
    requests: !request ? db.requests : updated(db.requests, event(request, "", actor,
      { action: item.id ? "Expense updated" : "Expense added", amount, expense: expense.id })) };
}
export const activeBill = (db, expense) => expense.id && db.bills.find(b => b.expense === expense.id && !b.cancelled);
export const providerExpense = (db, bill) => db.expenses.find(e => e.bill === bill.id && !e.voided);
// Collected utility money looks like profit until the provider's own invoice is recorded.
export const missingProvider = (db, bill) => !bill.cancelled && !bill.expense && bill.provider !== "none" && !providerExpense(db, bill);

export function voidExpense(db, id, reason, actor, today) {
  const e = db.expenses.find(e => e.id === id);
  if (!e || e.voided) throw Error("This expense was voided.");
  if (!reason?.trim()) throw Error("Enter a correction reason.");
  if (activeBill(db, e)) throw Error("Cancel the linked bill before voiding this expense.");
  const row = { ...logExpense(e, e, "Voided", actor), voided: reason.trim(), voidDate: today };
  const request = db.requests.find(r => r.id === e.request);
  return { ...db, expenses: updated(db.expenses, row),
    requests: !request ? db.requests : updated(db.requests, event(request, reason.trim(), actor,
      { action: "Expense voided", amount: e.amount, expense: id })) };
}

// Nothing is recorded automatically. The latest expense in a series says when the next one is expected.
const slot = e => e.occurrence || e.incurred;
const later = (date, repeat, n) => repeat === "Yearly" ? advance(date, "Quarterly", n * 4) : advance(date, repeat, n);
export function repeatsDue(db, today, property) {
  const series = new Map();
  for (const e of db.expenses) {
    if (!e.series || e.voided || (property && e.property !== property)) continue;
    if (!series.has(e.series)) series.set(e.series, []);
    series.get(e.series).push(e);
  }
  const rows = [];
  for (const items of series.values()) {
    items.sort((a, b) => slot(a).localeCompare(slot(b)));
    const expense = items.at(-1);
    if (!expense.repeat || db.properties.find(p => p.id === expense.property)?.archived) continue;
    // Count from the first date so a payment due on the 31st returns to the 31st after February.
    const anchor = slot(items.find(e => e.repeat === expense.repeat));
    const done = expense.skipped > slot(expense) ? expense.skipped : slot(expense);
    let next = anchor;
    for (let n = 1; next <= done; n++) next = later(anchor, expense.repeat, n);
    if (next <= add(today, 7)) rows.push({ expense, next });
  }
  return rows.sort((a, b) => a.next.localeCompare(b.next));
}
export function changeRepeat(db, expense, change, actor) {
  const action = change.skipped ? "Skipped once" : "Stopped repeating";
  return { ...db, expenses: updated(db.expenses, { ...logExpense(expense, expense, action, actor), ...change }) };
}
export function repeatDefaults(db, { expense: e, next }, today) {
  const a = db.agreements.find(a => a.id === e.agreement);
  const current = !a || (!a.cancelled && (!a.end || a.end >= next));
  const due = next <= today;
  return { ...e, id: undefined, created: undefined, history: undefined, photos: [], request: "", bill: "", skipped: undefined,
    inventoryItem: undefined, agreement: current ? e.agreement : "", tenant: current ? e.tenant : "",
    incurred: next, due: next, occurrence: next, paid: due, date: due ? next : today };
}

export function reimbursement(db, expense, agreement, due, actor) {
  const a = db.agreements.find(x => x.id === agreement && !x.cancelled);
  if (!a || !due || expense.voided || !expense.share || expense.direct || activeBill(db, expense) ||
      (expense.agreement && expense.agreement !== agreement) ||
      (expense.tenant && expense.tenant !== a.tenant) || (expense.room && expense.room !== a.room) ||
      !db.rooms.some(r => r.id === a.room && r.property === expense.property))
    throw Error("Check the property, room and tenant.");
  const bill = { id: crypto.randomUUID(), property: expense.property, currency: expense.currency,
    kind: "Custom", label: expense.title, expense: expense.id, start: expense.incurred, end: expense.incurred,
    due, split: "Manual", amount: expense.share, shares: [{ agreement, amount: expense.share }] };
  return { ...db, bills: [...db.bills, bill], expenses: updated(db.expenses,
    logExpense(expense, { ...expense, agreement, tenant: a.tenant }, "Billed to tenant", actor)) };
}

export function inventoryPurchase(db, request, name, today, actor) {
  const a = db.agreements.find(a => a.id === request.agreement);
  if (!name.trim() || request.voided || request.inventoryItem || !request.room || (a && (a.cancelled ||
      (a.end && a.end < today) || a.inventory?.some(i => i.check)))) throw Error("Check the property, room and tenant.");
  const key = a ? "inventory" : "inventoryTemplate";
  const table = a ? "agreements" : "rooms";
  const target = a || db.rooms.find(r => r.id === request.room);
  const item = { ...newItem(), name: name.trim(), condition: "New" };
  const saved = { ...db, [table]: updated(db[table], { ...target, [key]: [...(target[key] || []), item] }) };
  const linked = { ...request, inventoryItem: item.id };
  if (db.expenses.some(e => e.id === request.id)) return { ...saved,
    expenses: updated(db.expenses, logExpense(request, linked, "Added to inventory", actor)) };
  return { ...saved, requests: updated(db.requests, event(linked, "", actor, { action: "Added to inventory" })) };
}
