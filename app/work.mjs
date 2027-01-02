import { active, add, advance, split, sum } from "./ledger.mjs";
import { decimal, minorUnits } from "./currency.mjs";
import { newItem } from "./handover.mjs";
import { landlordCost } from "./cash-flow.mjs";

export const categories = ["Maintenance", "Repair", "Purchase", "Replacement", "Improvement", "Cleaning", "Insurance", "Administrative", "Other"];
export const expenseCategories = [...categories.slice(0, -1), "Utilities", "Tax", "Mortgage", "Management fees", "Other"];
export const repeats = ["Monthly", "Quarterly", "Yearly"];
// New requests are only ever New or Completed. The others are on requests saved when the form had a status.
const statuses = ["New", "Approved", "In progress", "Completed", "Declined", "Cancelled"];
export const isOpen = r => statuses.slice(0, 3).includes(r.status);
export const statusLabel = r => isOpen(r) ? "Open" : r.status;
// Older viewing requests. New ones need a tenant who is already renting.
export const waiting = r => r.conditional && !r.agreement;
export function deadline(r, today) {
  if (!isOpen(r) || waiting(r) || !r.due) return "";
  if (r.due < today) return "Overdue";
  return r.due <= add(today, 7) ? "Due soon" : "";
}
// Requests with a payment that is late, from a tenant or to a supplier. The work can be finished by then, or have no
// due date at all.
export const latePayments = (db, today, charges) => new Set(db.expenses.filter(e => e.request &&
  expenseStatus(e, today, charges) === "Overdue").map(e => e.request));
// Filters and counts treat today as due soon. Labels say that it's today.
export const dueLabel = (status, due, today) => status === "Due soon" && due === today ? "Due today" : status;
// Some languages have separate words for a payment that is due or late, which would be wrong for a request.
const requestLabels = { "Due date": "Work due date", Overdue: "Work overdue" };
export const requestLabel = key => requestLabels[key] || key;
export function matchesWork(row, filters) {
  return ["property", "room", "tenant", "agreement", "category", "request", "currency"].every(k =>
    !filters[k] || row[k] === filters[k]);
}
const priorities = ["Urgent", "High", "Normal", "Low"];
const priority = r => priorities.indexOf(r.priority || "Normal");
// The day it happened. Older requests, and ones sent by a tenant, only have the day they were added.
export const requestDate = r => r.date || new Date(r.created).toLocaleDateString("sv-SE");
// Costs can still be added to a finished request, so use the first event after it was last open.
const closedAt = r => r.timeline?.[r.timeline.findLastIndex(isOpen) + 1]?.at || r.created;
export function sortRequests(rows, sort) {
  const byDue = (a, b) => (a.due || "z").localeCompare(b.due || "z");
  const byPriority = (a, b) => priority(a) - priority(b);
  const byDate = (a, b) => requestDate(b).localeCompare(requestDate(a));
  const order = { Priority: [byPriority, byDue], Newest: [byDate] }[sort] || [byDue, byPriority];
  return rows.toSorted((a, b) => {
    if (isOpen(a) !== isOpen(b)) return isOpen(a) ? -1 : 1;
    // Nothing is left to do on these, so the latest one finished always comes first.
    if (!isOpen(a)) return closedAt(b) - closedAt(a);
    return order.reduce((result, compare) => result || compare(a, b), 0) || b.created - a.created;
  });
}
// Agreements running today, which are the only ones that can have a new request.
export function rentals(db, today, { property, room, tenant, agreement } = {}) {
  return db.agreements.filter(a => active(a, today) && matchesWork({ room: a.room, tenant: a.tenant, agreement: a.id,
    property: db.rooms.find(r => r.id === a.room).property }, { property, room, tenant, agreement }));
}

// Whether this person has added a request themselves. Ones a tenant sent have nobody on their first event.
export const hasAddedRequest = (db, actor) => db.requests.some(r => r.timeline?.[0]?.actor === actor);

// Requests an expense can belong to. Completed ones count, because invoices often arrive after the work.
export function linkableRequests(db, { property, room, tenant, agreement, request }) {
  const place = room || db.agreements.find(a => a.id === agreement)?.room;
  return db.requests.filter(r => r.id === request || (r.property === property && (!place || r.room === place) &&
    (!tenant || !r.tenant || r.tenant === tenant) && !["Declined", "Cancelled"].includes(r.status)))
    .sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || b.created - a.created);
}
// New records can't use a cancelled agreement, so an expense only takes its request's agreement while it stands.
export const requestLease = (db, request) => db.agreements.find(a => a.id === request?.agreement && !a.cancelled);

function updated(rows, row) {
  return rows.some(x => x.id === row.id) ? rows.map(x => x.id === row.id ? row : x) : [...rows, row];
}

function event(row, note, actor, details = {}) {
  return { ...row, timeline: [...(row.timeline || []), {
    at: Date.now(), actor, status: row.status, note, ...details,
  }] };
}

// Payments are voided and re-entered. Expenses and requests can be edited, so keep each change on the
// record itself. The database only accepts portfolio activity for rental tables.
const tracked = ["title", "amount", "share", "paid", "date", "due", "category", "supplier", "responsibility",
  "direct", "property", "room", "tenant", "agreement", "request", "repeat", "priority", "assignee", "description", "photos"];
function trackedValue(row, key) {
  const value = row[key];
  if (!value || value.length === 0) return "";
  // Moving an expense to another property can change its currency, so store both together.
  if (key === "amount" || key === "share") return decimal(value, row.currency) + " " + row.currency;
  return key === "photos" ? JSON.stringify(value) : value;
}
function changed(before, after) {
  return !before.id ? [] : tracked.map(k => [k, trackedValue(before, k), trackedValue(after, k)])
    .filter(([, from, to]) => from !== to)
    .map(change => ["description", "photos"].includes(change[0]) ? [change[0]] : change);
}
function logExpense(before, after, action, actor) {
  const changes = changed(before, after);
  if (action === "Edited" && !changes.length) return after;
  return { ...after, history: [...(before.history || []), { at: Date.now(), actor, action, ...(changes.length && { changes }) }] };
}

// A request's events together with those of its costs, oldest first. Saving a cost writes to both records at the
// same moment, so each of those pairs becomes one entry that keeps the fields that changed.
const costActions = { Created: "Expense added", Edited: "Expense updated", Voided: "Expense voided" };
export function requestTimeline(db, request) {
  const paired = new Set();
  const own = request.timeline.map(entry => {
    const cost = entry.expense && db.expenses.find(e => e.id === entry.expense);
    const log = cost?.history?.findLast(h => costActions[h.action] && h.at <= entry.at && entry.at - h.at < 1000);
    if (!log) return { ...entry, cost: cost?.title };
    paired.add(log);
    // The action already says that a cost was linked or unlinked, unless it moved between two requests.
    return { ...entry, cost: cost.title, changes: log.changes?.filter(([key, from, to]) => key !== "request" || (from && to)) };
  });
  const others = db.expenses.filter(e => e.request === request.id).flatMap(e => (e.history || [])
    .filter(h => !paired.has(h)).map(h => ({ ...h, action: costActions[h.action] || h.action, cost: e.title })));
  return [...own, ...others].sort((a, b) => a.at - b.at);
}

// What each tenant was billed for a cost. One bill can cover several tenants.
export const tenantCharges = (e, charges) => !e.share ? [] :
  charges.filter(c => c.expense === e.id || (e.bill && c.billId === e.bill));
// What is still open on a cost. A tenant share follows its bill, because that is where the tenant's payments are recorded.
export function payment(e, charges) {
  if (!e.share || e.direct) return { paid: e.paid, due: e.due };
  const billed = tenantCharges(e, charges);
  if (!billed.length) return { paid: false, partial: false, left: e.share };
  const left = sum(billed, "left");
  return { paid: !left, due: billed[0].due, partial: left < sum(billed), left };
}
export function expenseStatus(e, today, charges) {
  if (e.voided) return "Voided";
  const { paid, due } = payment(e, charges);
  if (paid) return e.share ? "Paid by tenant" : "Paid by landlord";
  if (due && due < today) return "Overdue";
  return due && due <= add(today, 7) ? "Due soon" : "Unpaid";
}
// The tenant owes a share that no bill covers. Cancelling the bill puts the expense back here.
export const toBill = (db, e) => !e.voided && !e.direct && !!e.share && !activeBill(db, e);
// What the landlord still owes a supplier. A tenant's unpaid share is money coming in, so it isn't one of these.
export const unpaidInvoice = e => !e.voided && !e.direct && !e.paid;
export function matchesExpense(db, e, filter, today, charges) {
  if (!filter) return true;
  if (filter === "To bill tenant") return toBill(db, e);
  if (filter === "Unpaid invoices") return unpaidInvoice(e);
  // The landlord also paid the supplier for a cost the tenant still owes a share of.
  if (filter === "Paid by landlord") return landlordCost(e);
  const status = expenseStatus(e, today, charges);
  return status === filter || (filter === "Unpaid" && ["Overdue", "Due soon"].includes(status));
}

// Newest first unless another order is chosen. Voided expenses aren't in any total, so the other orders put them last.
export function sortExpenses(rows, sort, charges) {
  const byDate = (a, b) => (b.paid || b.incurred).localeCompare(a.paid || a.incurred) || b.created - a.created;
  // Amounts only compare within one currency.
  if (sort === "Highest amount") return rows.toSorted((a, b) => Number(!!a.voided) - Number(!!b.voided) ||
    a.currency.localeCompare(b.currency) || b.amount - a.amount || byDate(a, b));
  if (sort !== "Due date") return rows.toSorted(byDate);
  // What is still owed comes first, even without a due date. Once paid, the due date no longer matters.
  const keys = new Map(rows.map(e => {
    const { paid, due } = payment(e, charges);
    return [e, e.voided ? [3, ""] : paid ? [2, ""] : due ? [0, due] : [1, ""]];
  }));
  return rows.toSorted((a, b) => {
    const [[rankA, dueA], [rankB, dueB]] = [keys.get(a), keys.get(b)];
    return rankA - rankB || dueA.localeCompare(dueB) || byDate(a, b);
  });
}

export function expenseTotals(rows, charges) {
  const open = rows.filter(e => !e.voided);
  // What is left of each tenant share, so part payments count. A share without a bill is still owed in full.
  const owed = open.map(e => ({ currency: e.currency, amount: payment(e, charges).left })).filter(e => e.amount);
  return { paid: open.filter(landlordCost), owed, unpaid: open.filter(unpaidInvoice), direct: open.filter(e => e.direct) };
}

// Only the status changes, so this works even if the form would now reject the request's other details.
export function requestStatus(db, id, status, actor) {
  const request = db.requests.find(r => r.id === id);
  return { ...db, requests: updated(db.requests, event({ ...request, status }, "", actor,
    { action: isOpen({ status }) ? "Reopened" : "Marked as done" })) };
}

// The day a cost belongs to. Nobody types it: a cost happened with its request, and any other cost when it was paid.
// Provider invoices and repeating expenses bring their own. Saved costs keep theirs unless what it came from changes.
export function costDate(db, item, { request, incurred, date }) {
  const source = db.requests.find(r => r.id === request);
  if (source) return item.request === request ? item.incurred : requestDate(source);
  if (item.id) return item.request || item.incurred === item.paid ? date : item.incurred;
  return incurred || date;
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
    // Older requests may have no agreement, or one that has ended. They stay editable but can't move to another like that.
    if ((!item.id || agreement !== (item.agreement || "")) && !rentals(db, today).includes(lease))
      throw Error("Requests are only for tenants who are renting now. Record other repairs under Expenses.");
    const { priority, date, due, assignee } = values;
    if (!date || date > today) throw Error("Check the request date.");
    const before = item.id ? { ...item, date: requestDate(item) } : item;
    const saved = { ...row, status: item.status || "New", priority, date, due, assignee,
      ...(agreement && { stage: "During tenancy", contact: "", conditional: false }),
    };
    const changes = changed(before, saved);
    const request = !item.id ? event(saved, undefined, actor, { action: "Created", photos: photos.length })
      : changes.length ? event(saved, undefined, actor, { action: "Edited", changes }) : saved;
    // Costs and their bills move with the request, unless they had a date of their own.
    const moved = before.date === date ? [] : linked.filter(e => !e.voided && e.incurred === before.date);
    const bills = moved.map(e => activeBill(db, e)).filter(b => b?.start === before.date && b.end === before.date);
    return { ...db, requests: updated(db.requests, request),
      expenses: db.expenses.map(e => moved.includes(e) ? { ...e, incurred: date } : e),
      bills: db.bills.map(b => bills.includes(b) ? { ...b, start: date, end: date } : b) };
  }
  const request = db.requests.find(r => r.id === values.request);
  if (values.request && (!request || request.property !== property || request.room !== room))
    throw Error("Check the property, room and tenant.");
  const amount = minorUnits(String(values.amount).replace(/\.$/, ""), currency);
  const share = row.responsibility === "Tenant" ? amount :
    row.responsibility === "Shared" ? minorUnits(String(values.share).replace(/\.$/, ""), currency) : 0;
  if (!amount || (row.responsibility === "Shared" && (!share || share >= amount)))
    throw Error("Tenant share must be positive and less than the total.");
  // Suppliers are paid as costs come up, by the landlord or directly by the tenant. Only a provider invoice recorded
  // from a bill can be saved as unpaid.
  const settled = values.paid || !values.bill || !!item.share;
  const paid = settled ? values.date : "";
  if ((settled && !paid) || paid > today) throw Error("Check the payment date.");
  const provided = values.bill && db.bills.find(b => b.id === values.bill);
  if (values.bill && provided?.property !== property) throw Error("Check the property, room and tenant.");
  if (provided && !item.id && providerExpense(db, provided)) throw Error("This bill already has a provider expense.");
  const repeat = repeats.includes(values.repeat) ? values.repeat : "";
  const direct = row.responsibility === "Tenant" && !!values.direct;
  const incurred = costDate(db, item, values);
  const billed = billsTenant(db, item, values), several = splitsCost(values);
  const bill = activeBill(db, item);
  if (billed && several) {
    const allowed = new Set(costPayers(db, { property, agreement, incurred, paid }, bill).map(a => a.id));
    if (!request || !values.billDue || !values.payers.every(id => allowed.has(id))) throw Error("Check the property, room and tenant.");
  }
  const shares = !billed ? [] : several ? costShares(share, currency, values.payers, values.parts) : [{ agreement, amount: share }];
  const owes = id => shares.find(s => s.agreement === id)?.amount || 0;
  // The tenant's bill follows the expense. It can't move to another property, so there they get a new one.
  const kept = billed && bill?.property === property;
  // Payments stay on the bill, so nobody's share can drop below what they already paid.
  if (bill?.shares.some(s => billPaid(db, bill, s.agreement) > (kept ? owes(s.agreement) : 0)))
    throw Error("A tenant has already paid more than this. Void their payment before reducing their share.");
  const same = kept && shares.length === bill.shares.length && bill.shares.every(s => s.amount === owes(s.agreement));
  // One tenant's bill points to its expense. With several tenants, the expense points to the bill.
  const joint = kept && (same ? !bill.expense : several);
  const expense = logExpense(item, { ...row, amount, share, paid, supplier: values.supplier?.trim(), request: values.request || "",
    direct, incurred, actor,
    due: values.due || "", bill: !bill ? values.bill || "" : joint ? bill.id : "", repeat, occurrence: values.occurrence || "",
    series: values.series || (repeat ? row.id : ""),
  }, item.id ? "Edited" : "Created", actor);
  let { requests } = db;
  const previous = item.request !== expense.request && requests.find(r => r.id === item.request);
  if (previous) requests = updated(requests, event(previous, "", actor,
    { action: "Expense unlinked", amount: item.amount, expense: expense.id }));
  if (request) requests = updated(requests, event(request, "", actor, { amount, expense: expense.id,
    action: !item.id ? "Expense added" : item.request === request.id ? "Expense updated" : "Expense linked" }));
  const saved = { ...db, expenses: updated(db.expenses, expense), requests };
  if (bill) saved.bills = updated(db.bills, !kept ? { ...bill, cancelled: today, cancelReason: values.cancelReason || "Expense updated" } : {
    ...bill, due: values.billDue || bill.due, expense: joint ? undefined : expense.id,
    ...(!same && { amount: share, shares, split: several && !values.parts ? "Equal" : "Manual" }),
    // These came from the expense, unless they were changed on the bill.
    ...(bill.label === item.title && { label: expense.title }),
    ...(bill.start === item.incurred && bill.end === item.incurred && { start: expense.incurred, end: expense.incurred }),
  });
  if (!billed || kept) return saved;
  if (!several) return reimbursement(saved, expense, agreement, values.billDue, actor);
  const shared = { id: crypto.randomUUID(), property, currency, kind: "Custom", label: expense.title, start: expense.incurred,
    end: expense.incurred, due: values.billDue, split: values.parts ? "Manual" : "Equal", amount: share, shares };
  const added = { ...saved, bills: [...saved.bills, shared] };
  return { ...added, expenses: splitCost(added, expense.id, shared, actor) };
}
const billPaid = (db, bill, agreement) => sum(db.entries.filter(x => !x.voided && x.target === bill.id + ":" + agreement));
// Who can share a request's cost: its own tenant, everyone renting in the property on the day it happened or was paid,
// and anyone already on its bill.
export function costPayers(db, { property, agreement, incurred, paid }, bill) {
  const rooms = new Set(db.rooms.filter(r => r.property === property).map(r => r.id));
  return db.agreements.filter(a => rooms.has(a.room) && !a.cancelled &&
    (a.id === agreement || active(a, incurred) || active(a, paid) || !!bill?.shares.some(s => s.agreement === a.id)));
}
const units = (value, currency) => minorUnits(String(value || "").replace(/\.$/, ""), currency);
// Equal shares, unless amounts were typed for each tenant.
const costShares = (total, currency, payers, parts) => split(total, payers.map(agreement => ({ agreement,
  amount: parts ? units(parts[agreement], currency) : undefined })));
// Divides a cost between tenants, and the landlord if they take part. The landlord is counted first, so any unit left
// over from an equal split is theirs. When the tenants' shares are typed, the landlord covers the rest.
export function divideCost(amount, currency, payers, landlord, parts) {
  if (!landlord && !payers.length) throw Error("Tick at least one person under Split between.");
  const total = units(amount, currency);
  if (!landlord || !parts) return costShares(total, currency, [...(landlord ? ["landlord"] : []), ...payers], parts);
  const typed = payers.map(agreement => ({ agreement, amount: units(parts[agreement], currency) }));
  const rest = total - sum(typed);
  if (rest <= 0 || typed.some(share => !share.amount)) throw Error("Tenant share must be positive and less than the total.");
  return [{ agreement: "landlord", amount: rest }, ...typed];
}
// Anyone other than just the request's own tenant needs a shared bill.
const splitsCost = ({ payers, agreement }) => !!payers && payers.join() !== (agreement || "");
// Whether the tenants have a bill once this is saved. A new share is billed, and an active bill is kept up to date.
// Editing an unbilled share bills it only if what the tenant owes changes, so fixing a typo in the title never brings
// back a bill that was cancelled. Takes the values typed in the form.
export function billsTenant(db, item, values) {
  const { responsibility, amount, share, direct, agreement } = values;
  const tenantPays = responsibility === "Tenant";
  if (responsibility === "Landlord" || (tenantPays && direct)) return false;
  return splitsCost(values) || db.agreements.some(a => a.id === agreement && !a.cancelled) &&
    (!item.id || !!activeBill(db, item) || !!item.direct || item.agreement !== agreement ||
      Number(tenantPays ? amount : share) !== Number(decimal(item.share, item.currency)));
}
export const activeBill = (db, expense) => expense.id && db.bills.find(b => !b.cancelled &&
  (b.expense === expense.id || (!!expense.share && b.id === expense.bill)));
export const providerExpense = (db, bill) => db.expenses.find(e => e.bill === bill.id && !e.voided);
// Collected utility money looks like profit until the provider's own invoice is recorded.
export const missingProvider = (db, bill) => !bill.cancelled && !bill.expense && bill.provider !== "none" && !providerExpense(db, bill);
// The landlord said there is no invoice, so what tenants pay on this bill repays nothing.
export const noInvoice = (db, bill) => bill?.provider === "none" && !bill.expense && !providerExpense(db, bill);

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
    incurred: next, due: next, occurrence: next, paid: false, date: due ? next : today };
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

// A request's cost can be split between several tenants with a normal bill. The cost becomes that bill's provider
// invoice, so it's neither counted twice nor reported as missing, and its tenant share is always the bill's amount.
export const canSplit = (db, e) => !!e.request && !e.bill && !e.voided && e.responsibility === "Landlord" &&
  costPayers(db, e).some(a => a.id !== e.agreement);
export function splitCost(db, id, bill, actor) {
  const e = db.expenses.find(e => e.id === id);
  if (!e?.request || e.voided || e.direct || e.property !== bill.property || (e.bill || bill.id) !== bill.id ||
      (activeBill(db, e) || bill).id !== bill.id) throw Error("Check the property, room and tenant.");
  if (bill.amount > e.amount) throw Error("Tenants can’t be charged more than the cost.");
  const responsibility = bill.amount === e.amount ? "Tenant" : "Shared";
  return updated(db.expenses, logExpense(e, { ...e, bill: bill.id, share: bill.amount, responsibility },
    e.bill ? "Edited" : "Billed to tenants", actor));
}
export const splitExpense = (db, bill) => db.expenses.find(e => e.bill === bill && e.request && !e.voided);
// Cancelling the bill leaves the cost with the landlord, who can split it again or bill one tenant.
// Other provider invoices have no request and stay with their cancelled bill.
export function unsplitCost(db, bill, actor) {
  const e = splitExpense(db, bill);
  return !e ? db.expenses : updated(db.expenses,
    logExpense(e, { ...e, bill: "", share: 0, responsibility: "Landlord" }, "Bill cancelled", actor));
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
