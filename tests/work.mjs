import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { withCurrencies, currencyLocked } from "../app/currency.mjs";
import { canDelete } from "../app/record-lifecycle.mjs";
import { ledger } from "../app/ledger.mjs";
import { cashFlow, cashMovement, direction } from "../app/cash-flow.mjs";
import { canSplit, changeRepeat, costDate, costPayers, deadline, divideCost, dueLabel, expenseStatus, expenseTotals, hasAddedRequest, inventoryPurchase, missingProvider, noInvoice,
  linkableRequests, matchesExpense, payment, reimbursement, rentals, repeatDefaults, repeatsDue, requestDate, requestLease, requestStatus, requestTimeline, sortExpenses, sortRequests, splitCost, statusLabel, toBill, unsplitCost, voidExpense, workRecord } from "../app/work.mjs";
import { tenantResponse } from "../app/api/tenant-requests/service.mjs";
import { digest } from "../app/api/push/digest.mjs";
import { digest as email } from "../app/api/cron/reminders/send.mjs";

const today = "2026-12-29";
const lease = { id: "a", room: "r", tenant: "t", start: today, currency: "VND", terms: [] };
function portfolio() {
  return withCurrencies({
    properties: [{ id: "p", currency: "VND" }, { id: "s", currency: "USD" }],
    rooms: [{ id: "r", property: "p" }], tenants: [{ id: "t" }], agreements: [], entries: [], bills: [],
  });
}
const values = { property: "p", category: "Maintenance", title: "Roof", amount: "150000", paid: true,
  date: today, billDue: today, responsibility: "Landlord" };
const flow = db => cashFlow(db.entries, db.expenses, row => row.currency || lease.currency);
const cost = (db, fields, e = {}) => workRecord(db, "Expense", e, { ...values, ...fields }, "owner", today);

test("property maintenance without rentals, paid vs unpaid, direct payments and independent currencies", () => {
  let db = cost(portfolio(), {});
  assert.equal(db.expenses[0].tenant, "");
  assert.equal(currencyLocked(db, "p"), true);
  assert.equal(canDelete(db, "properties", "p"), false);
  // Only a provider invoice can be recorded before the landlord pays it.
  const provided = { id: "b", property: "p", currency: "VND", amount: 90000, shares: [] };
  db = cost({ ...db, bills: [provided] }, { bill: "b", paid: false });
  db = cost(db, { responsibility: "Tenant", direct: true });
  db = cost(db, { property: "s", amount: "8.99" });
  assert.deepEqual([...flow(db)].map(([currency, { net }]) => [currency, net]), [["VND", -150000], ["USD", -899]]);
  const { paid, owed, unpaid, direct } = expenseTotals(db.expenses, []);
  assert.deepEqual([paid.length, owed.length, unpaid.length, direct.length], [2, 0, 1, 1]);
  assert.deepEqual(db.bills, [provided]);
  assert.throws(() => cost(db, { property: "s", room: "r" }));
  db = cost(db, { room: "r", category: "Purchase" });
  db = inventoryPurchase(db, db.expenses.at(-1), "Fan", today, "owner");
  assert.equal(db.rooms[0].inventoryTemplate[0].name, "Fan");
  assert.equal(db.requests.length, 0);
});

test("only tenants renting today can have a new request, and older requests stay editable", () => {
  const add = (agreements, fields = {}, item = {}, db = portfolio()) => workRecord({ ...db, agreements }, "Request", item,
    { ...values, ...item, room: "r", tenant: "t", agreement: "a", ...fields }, "owner", today);
  const [created] = add([lease]).requests;
  assert.deepEqual([created.agreement, created.tenant, created.stage, created.status], ["a", "t", "During tenancy", "New"]);
  assert.ok(add([{ ...lease, start: "2026-01-01", end: today }]).requests.length);
  const past = { ...lease, start: "2026-01-01", end: "2026-12-28" };
  for (const a of [{ ...lease, start: "2026-12-30" }, past]) assert.throws(() => add([a]), /renting now/);
  assert.throws(() => add([{ ...lease, cancelled: today }]));
  assert.throws(() => add([lease], { agreement: "" }), /renting now/);
  assert.throws(() => add([lease], { room: "", tenant: "", agreement: "" }), /renting now/);

  // The form offers the same agreements, narrowed to where it was opened.
  const db = { ...portfolio(), agreements: [lease, { ...past, id: "past" }] };
  assert.deepEqual(rentals(db, today, { room: "r", status: "Open" }).map(a => a.id), ["a"]);
  assert.deepEqual(rentals(db, today, { property: "s" }), []);

  // Once the agreement ends, its requests can still be edited. The form leaves the status alone, including older ones.
  for (const status of ["Completed", "In progress", "Declined"]) {
    const [edited] = add([past], { title: "Bunk bed", status: "New" }, { ...created, status }).requests;
    assert.deepEqual([edited.title, edited.status, edited.timeline.at(-1).action], ["Bunk bed", status, "Edited"]);
  }
  assert.deepEqual(["New", "Approved", "In progress", "Completed", "Declined"].map(status => statusLabel({ status })),
    ["Open", "Open", "Open", "Completed", "Declined"]);
  assert.throws(() => add([past], { agreement: "" }, created), /renting now/);

  // A viewing request from before this rule keeps its details, pauses its deadline and can join a tenant later.
  const viewing = { ...created, tenant: "", agreement: "", contact: "Lee", stage: "Viewing", conditional: true, due: today };
  const saved = add([], { title: "Bunk bed", tenant: "", agreement: "", due: today }, viewing).requests[0];
  assert.deepEqual([saved.title, saved.contact, saved.stage, saved.conditional], ["Bunk bed", "Lee", "Viewing", true]);
  assert.equal(deadline(saved, today), "");
  const joined = add([lease], { due: today }, saved).requests[0];
  assert.deepEqual([joined.agreement, joined.contact, joined.stage], ["a", "", "During tenancy"]);
  assert.equal(deadline(joined, today), "Due soon");
});

test("each person's first request is the first one they add themselves", () => {
  const add = (db, actor) => workRecord(db, "Request", {}, { ...values, room: "r", tenant: "t", agreement: "a" }, actor, today);
  // A tenant's request and one the owner added don't count for a manager.
  const sent = { id: "q", property: "p", timeline: [{ at: 1, status: "New", action: "Submitted by tenant" }] };
  let db = { ...portfolio(), agreements: [lease], requests: [sent] };
  assert.equal(hasAddedRequest(db, "owner"), false);
  db = add(requestStatus(db, "q", "Completed", "owner"), "manager");
  assert.deepEqual(["owner", "manager"].map(actor => hasAddedRequest(db, actor)), [false, true]);
  assert.equal(hasAddedRequest(add(db, "owner"), "owner"), true);
});

test("deadlines, inventory and shared costs, which bill the tenant when saved", async () => {
  let db = workRecord({ ...portfolio(), agreements: [lease] }, "Request", {}, { ...values, title: "Bed", category: "Purchase",
    room: "r", tenant: "t", agreement: "a", due: today }, "owner", today);
  const id = db.requests[0].id;
  assert.equal(deadline(db.requests[0], today), "Due soon");
  assert.equal((await digest({ data: db, today, options: { requests: true }, scheduled: true })).target, "requests");
  assert.match((await email(db, today, "en", "https://example.test")).text, /Request deadlines/);
  db = inventoryPurchase(db, db.requests[0], "Bed", today, "owner");
  assert.equal(db.agreements[0].inventory[0].name, "Bed");
  const options = { request: id, agreement: "a", tenant: "t", room: "r", responsibility: "Shared", share: "50000" };
  assert.throws(() => cost(db, { ...options, share: "150000" }));
  db = cost(db, options);
  db = cost(db, { ...options, amount: "80000" });
  // Each cost has its own bill, for the tenant share only.
  assert.deepEqual(db.bills.map(b => [b.expense, b.amount, b.due]), db.expenses.map(e => [e.id, 50000, today]));
  assert.equal(db.requests[0].timeline.length, 4);
  assert.equal(ledger(db, today).charges[0].left, 50000);
  assert.throws(() => reimbursement(db, db.expenses[0], "a", today));
  // Editing a billed cost updates its own bill, and only that one.
  assert.deepEqual(cost(db, { ...options, share: "40000" }, db.expenses[0]).bills.map(b => [b.id, b.amount, b.shares]),
    db.bills.map((b, i) => [b.id, i ? 50000 : 40000, [{ agreement: "a", amount: i ? 50000 : 40000 }]]));
  db.entries = ["Rent","Bill","Received","Applied"].map(kind => ({ agreement: "a", kind, amount: 50000, date: today }));
  // Rent, bill and applied deposit count. The deposit received doesn't.
  assert.equal(flow(db).get("VND").net, 150000 - 230000);
  assert.equal(deadline({ ...db.requests[0], status: "Completed" }, today), "");
  // Marking as done and undoing it change only the status, even once the agreement is cancelled.
  const { timeline, ...before } = db.requests[0];
  let done = requestStatus({ ...db, agreements: [{ ...lease, cancelled: today }] }, id, "Completed", "owner");
  assert.equal(done.requests[0].status, "Completed");
  done = requestStatus(done, id, "New", "owner");
  const { timeline: events, ...after } = done.requests[0];
  assert.deepEqual(after, before);
  assert.deepEqual(events.slice(timeline.length).map(e => [e.action, e.status, e.actor]),
    [["Marked as done", "Completed", "owner"], ["Reopened", "New", "owner"]]);
  // Requests no longer ask for an estimate. Editing an older one keeps the amount it was saved with.
  const old = { ...db.requests[0], estimate: 100000 };
  const edited = workRecord({ ...db, requests: [old] }, "Request", old, { ...old, title: "Bunk bed" }, "owner", today);
  assert.deepEqual([edited.requests[0].title, edited.requests[0].estimate], ["Bunk bed", 100000]);
});

test("expenses keep each change, and voiding needs a reason and leaves totals", () => {
  const invoice = { bill: "b", due: "2026-12-28" };
  let db = cost({ ...portfolio(), bills: [{ id: "b", property: "p", shares: [] }] }, { ...invoice, paid: false });
  assert.equal(expenseStatus(db.expenses[0], today, []), "Overdue");
  assert.equal(expenseStatus({ ...db.expenses[0], due: "2027-01-05" }, today, []), "Due soon");
  assert.equal(expenseStatus({ ...db.expenses[0], due: "2027-01-06" }, today, []), "Unpaid");
  // Today still counts as due soon in filters. Only the label is different.
  assert.equal(expenseStatus({ ...db.expenses[0], due: today }, today, []), "Due soon");
  assert.deepEqual([dueLabel("Due soon", today, today), dueLabel("Due soon", "2026-12-30", today), dueLabel("Overdue", "2026-12-28", today)],
    ["Due today", "Due soon", "Overdue"]);
  db = cost(db, { ...invoice, amount: "50000" }, db.expenses[0]);
  const [created, edited] = db.expenses[0].history;
  assert.equal(created.action, "Created");
  assert.deepEqual(edited.changes, [["amount", "150000 VND", "50000 VND"], ["paid", "", today]]);
  assert.equal(edited.actor, "owner");
  const same = cost(db, { ...invoice, amount: "50000" }, db.expenses[0]);
  assert.equal(same.expenses[0].history.length, 2);
  const { id } = db.expenses[0];
  assert.throws(() => voidExpense(db, id, " ", "owner", today), /reason/);
  db = voidExpense(db, id, "Duplicate", "owner", today);
  assert.equal(expenseStatus(db.expenses[0], today, []), "Voided");
  assert.equal(db.expenses[0].history.at(-1).action, "Voided");
  assert.equal(flow(db).size, 0);
  assert.throws(() => cost(db, {}, db.expenses[0]), /voided/);
  assert.throws(() => voidExpense(db, id, "Again", "owner", today), /voided/);
  let shared = cost({ ...portfolio(), agreements: [lease] }, { responsibility: "Shared", share: "50000", agreement: "a", tenant: "t", room: "r" });
  assert.throws(() => voidExpense(shared, shared.expenses[0].id, "Duplicate", "owner", today), /linked bill/);
  shared.bills[0].cancelled = true;
  assert.ok(voidExpense(shared, shared.expenses[0].id, "Duplicate", "owner", today).expenses[0].voided);
});

test("a bill has one provider expense, and is flagged until it has one or needs none", () => {
  const bill = { id: "b", property: "p", currency: "VND", amount: 90000, shares: [] };
  let db = { ...portfolio(), bills: [bill] };
  assert.equal(missingProvider(db, bill), true);
  assert.equal(missingProvider(db, { ...bill, provider: "none" }), false);
  assert.deepEqual([bill, { ...bill, provider: "none" }, { ...bill, provider: "none", expense: "e" }, undefined].map(b => noInvoice(db, b)),
    [false, true, false, false]);
  assert.equal(missingProvider(db, { ...bill, expense: "e" }), false);
  assert.throws(() => cost(db, { bill: "b", property: "s" }));
  db = cost(db, { bill: "b", category: "Utilities" });
  assert.equal(missingProvider(db, bill), false);
  assert.equal(noInvoice(db, { ...bill, provider: "none" }), false);
  assert.throws(() => cost(db, { bill: "b" }), /already/);
  db = cost(db, { bill: "b", amount: "80000", category: "Utilities" }, db.expenses[0]);
  db = voidExpense(db, db.expenses[0].id, "Wrong bill", "owner", today);
  assert.equal(missingProvider(db, bill), true);
  assert.equal(cost(db, { bill: "b" }).expenses.length, 2);
});

test("a request's cost can be shared by several tenants, and goes back to the landlord when that bill is cancelled", t => {
  // Each save happens at its own time, which is what orders the timeline.
  t.mock.timers.enable({ apis: ["Date"], now: 1000000 });
  const later = () => t.mock.timers.tick(60000);
  const place = { room: "r", tenant: "t", agreement: "a" };
  const other = (id, more) => ({ ...lease, id, room: "r" + id, tenant: "t" + id, ...more });
  let db = { ...portfolio(), tenants: ["t", "tb", "tc"].map(id => ({ id })),
    agreements: [lease, other("b"), other("c"), other("late", { start: "2027-02-01" }), other("away", { room: "x" }), other("off", { cancelled: today })] };
  db.rooms = [...db.rooms, ...["rb", "rc", "rlate", "roff"].map(id => ({ id, property: "p" })), { id: "x", property: "s" }];
  db = workRecord(db, "Request", {}, { ...values, ...place }, "owner", today);
  later();
  // Everyone renting in the property that day. The request's own tenant stays even if the rental has ended.
  assert.deepEqual(costPayers(db, { property: "p", agreement: "a", incurred: today }).map(a => a.id), ["a", "b", "c"]);
  assert.deepEqual(costPayers(db, { property: "p", agreement: "a", incurred: "2026-01-01" }).map(a => a.id), ["a"]);
  const linked = { ...place, request: db.requests[0].id }, everyone = { ...linked, responsibility: "Tenant", payers: ["a", "b", "c"] };
  const lefts = db => ledger(db, today).charges.map(c => [c.agreement, c.left]);
  const status = db => expenseStatus(db.expenses[0], today, ledger(db, today).charges);

  // Equal shares of the full cost, on one bill.
  const landlord = cost(db, linked);
  const shared = cost(db, { ...everyone, amount: "100001" });
  assert.deepEqual([shared.bills.length, shared.bills[0].split, shared.bills[0].amount, shared.bills[0].due], [1, "Equal", 100001, today]);
  assert.deepEqual(lefts(shared), [["a", 33334], ["b", 33334], ["c", 33333]]);
  const [e] = shared.expenses;
  assert.deepEqual([e.bill, e.share, e.responsibility, e.paid], [shared.bills[0].id, 100001, "Tenant", today]);
  assert.equal(missingProvider(shared, shared.bills[0]), false);
  assert.equal(toBill(shared, e), false);
  assert.deepEqual(flow(shared), flow(cost(db, { ...linked, amount: "100001" })));
  // The landlord can keep a part, and each share can be typed.
  const typed = { ...linked, responsibility: "Shared", share: "90000", payers: ["b", "c"], parts: { b: "60000", c: "30000" } };
  const partly = cost(db, typed);
  assert.deepEqual([partly.bills[0].split, partly.expenses[0].share, ...lefts(partly)], ["Manual", 90000, ["b", 60000], ["c", 30000]]);
  for (const [fields, reason] of [[{ parts: { b: "60000", c: "20000" } }, /add up/], [{ parts: { b: "90000" } }, /./], [{ payers: [] }, /participants/],
    [{ payers: ["b", "late"], parts: undefined }, /Check the property/], [{ payers: ["b", "away"], parts: undefined }, /Check the property/],
    [{ payers: ["b", "off"], parts: undefined }, /Check the property/], [{ billDue: "" }, /Check the property/], [{ request: "" }, /Check the property/]])
    assert.throws(() => cost(db, { ...typed, ...fields }), reason);
  // One other tenant works too. Only the request's own tenant is still a plain reimbursement.
  assert.deepEqual(lefts(cost(db, { ...everyone, payers: ["b"] })), [["b", 150000]]);
  const single = cost(db, { ...everyone, payers: ["a"] });
  assert.deepEqual([single.bills[0].expense, single.expenses[0].bill], [single.expenses[0].id, ""]);

  // The cost is paid once every tenant has paid.
  assert.equal(status(shared), "Due soon");
  const pay = (db, ids) => ({ ...db, entries: ids.map(id => ({ id, agreement: id, kind: "Bill", date: today, created: 1,
    target: db.bills[0].id + ":" + id, amount: db.bills[0].shares.find(s => s.agreement === id).amount })) });
  const some = pay(shared, ["a", "b"]);
  assert.deepEqual(payment(e, ledger(some, today).charges), { paid: false, due: today, partial: true, left: 33333 });
  assert.deepEqual(expenseTotals(some.expenses, ledger(some, today).charges).owed, [{ currency: "VND", amount: 33333 }]);
  assert.equal(status(pay(shared, ["a", "b", "c"])), "Paid by tenant");

  // Editing the cost updates the bill, and other edits leave its shares alone.
  later();
  const saved = { ...everyone, amount: "100001", bill: e.bill };
  const cheaper = cost(shared, { ...saved, amount: "90000" }, e);
  assert.deepEqual([cheaper.bills.length, cheaper.bills[0].id, cheaper.bills[0].amount, ...lefts(cheaper)],
    [1, e.bill, 90000, ["a", 30000], ["b", 30000], ["c", 30000]]);
  // With one tenant left it's their own bill, and it can be shared again. It's the same bill throughout, so payments stay on it.
  const alone = cost(shared, { ...saved, payers: ["a"] }, e);
  assert.deepEqual([alone.bills.length, alone.bills[0].id, alone.bills[0].expense, alone.expenses[0].bill, ...lefts(alone)],
    [1, e.bill, e.id, "", ["a", 100001]]);
  const again = cost(alone, { ...saved, bill: "", payers: ["a", "b"] }, alone.expenses[0]);
  assert.deepEqual([again.bills.length, again.bills[0].id, again.bills[0].expense, again.expenses[0].bill, ...lefts(again)],
    [1, e.bill, undefined, e.bill, ["a", 50001], ["b", 50000]]);
  // Nobody's share can drop below what they paid, but everyone else's can still change.
  const part = pay(shared, ["a"]);
  for (const fields of [{ amount: "90000" }, { payers: ["b", "c"] }, { responsibility: "Landlord", payers: undefined }, { direct: true, payers: undefined }])
    assert.throws(() => cost(part, { ...saved, ...fields }, e), /already paid more/);
  assert.deepEqual(lefts(cost(part, { ...saved, payers: ["a", "b"] }, e)), [["a", 16667], ["b", 50000]]);
  // Someone on the bill can stay on it, even if the request's new date is outside their rental. The cost and bill follow it.
  const earlier = workRecord(shared, "Request", shared.requests[0], { ...shared.requests[0], date: "2026-01-01" }, "owner", today);
  assert.deepEqual([earlier.expenses[0].incurred, earlier.bills[0].start, earlier.bills[0].end], ["2026-01-01", "2026-01-01", "2026-01-01"]);
  assert.equal(cost(earlier, saved, earlier.expenses[0]).bills[0].shares.length, 3);
  assert.throws(() => voidExpense(shared, e.id, "Duplicate", "owner", today), /linked bill/);
  db = cost(shared, { ...saved, title: "Roof tiles" }, e);
  assert.deepEqual([db.bills.length, db.expenses[0].title, db.expenses[0].bill], [1, "Roof tiles", e.bill]);
  later();
  const less = { ...db.bills[0], amount: 60000, shares: ["a", "b"].map(agreement => ({ agreement, amount: 30000 })) };
  assert.throws(() => splitCost(db, e.id, { ...less, amount: 100002 }, "owner"), /more than the cost/);
  assert.throws(() => splitCost(db, e.id, { ...less, id: "another" }, "owner"), /Check the property/);
  db = { ...db, bills: [less], expenses: splitCost(db, e.id, less, "owner") };
  assert.deepEqual([db.expenses[0].share, db.expenses[0].responsibility], [60000, "Shared"]);
  later();
  db = { ...db, bills: [{ ...less, cancelled: today }], expenses: unsplitCost(db, e.bill, "owner") };
  const [back] = db.expenses;
  assert.deepEqual([back.bill, back.share, back.responsibility, toBill(db, back)], ["", 0, "Landlord", false]);
  assert.deepEqual(requestTimeline(db, db.requests[0]).map(row => row.action),
    ["Created", "Expense added", "Billed to tenants", "Expense updated", "Expense updated", "Bill cancelled"]);
  // It can then be shared again, like any request cost that the landlord covers when others live there.
  assert.equal(canSplit(db, back), true);
  assert.equal(cost(db, { ...saved, bill: "", payers: ["a", "c"] }, back).bills.length, 2);
  for (const fields of [{ request: "" }, { bill: "x" }, { voided: "Typo" }, { responsibility: "Shared" }, { incurred: "2026-01-01", paid: "2026-01-01" }])
    assert.equal(canSplit(db, { ...landlord.expenses[0], ...fields }), false);
  // A provider invoice recorded from a bill, and a voided cost, stay as they are.
  const others = [{ id: "x", bill: "split", request: "" }, { id: "y", bill: "split", request: "q", voided: "Typo" }];
  assert.deepEqual(unsplitCost({ expenses: others }, "split", "owner"), others);
});

test("a billed cost can be edited, and its bill follows", () => {
  const next = { ...lease, id: "b", room: "r2", tenant: "t2" };
  const start = { ...portfolio(), tenants: [{ id: "t" }, { id: "t2" }], agreements: [lease, next] };
  start.rooms = [...start.rooms, { id: "r2", property: "p" }];
  const fields = { responsibility: "Tenant", agreement: "a", tenant: "t", room: "r", billDue: "2027-01-10" };
  const db = cost(start, fields), [e] = db.expenses, [bill] = db.bills;
  const edit = changes => cost(db, { ...fields, ...changes }, e);
  const paying = amount => ({ ...db, entries: [{ id: "x", kind: "Bill", agreement: "a", target: bill.id + ":a", amount, date: today, created: 1 }] });
  // Saving without changes leaves the bill as it was.
  assert.deepEqual(JSON.parse(JSON.stringify(edit({}).bills)), [bill]);
  // The name, dates and amount all reach the bill, which keeps its ID. Without a request, a cost is dated by its payment.
  const [changed] = edit({ title: "Gutter", amount: "90000", date: "2026-12-28", billDue: "2027-02-01" }).bills;
  assert.deepEqual(changed, { ...bill, label: "Gutter", amount: 90000, shares: [{ agreement: "a", amount: 90000 }],
    start: "2026-12-28", end: "2026-12-28", due: "2027-02-01" });
  // Changes made on the bill itself aren't overwritten.
  const renamed = { ...db, bills: [{ ...bill, label: "Leak", start: "2026-12-01" }] };
  const [own] = cost(renamed, { ...fields, title: "Gutter", date: "2026-12-28" }, e).bills;
  assert.deepEqual([own.label, own.start, own.end], ["Leak", "2026-12-01", today]);
  assert.deepEqual(edit({ responsibility: "Shared", share: "50000" }).bills[0].shares, [{ agreement: "a", amount: 50000 }]);
  // Another tenant takes over the bill.
  const moved = edit({ agreement: "b", tenant: "t2", room: "r2" });
  assert.deepEqual([moved.bills.length, moved.bills[0].shares, moved.expenses[0].tenant], [1, [{ agreement: "b", amount: 150000 }], "t2"]);
  // Once tenants owe nothing, the bill is cancelled. Charging them again adds a new one.
  for (const free of [{ responsibility: "Landlord" }, { direct: true }, { agreement: "", tenant: "" }]) {
    const result = edit({ ...free, cancelReason: "Changed" });
    assert.deepEqual(result.bills, [{ ...bill, cancelled: today, cancelReason: "Changed" }]);
    assert.equal(cost(result, fields, result.expenses[0]).bills.filter(b => !b.cancelled).length, 1);
  }
  // A bill belongs to one property, so moving the cost replaces it.
  const usd = { ...next, id: "c", room: "x", currency: "USD" };
  const abroad = cost({ ...db, rooms: [...db.rooms, { id: "x", property: "s" }], agreements: [...db.agreements, usd] },
    { ...fields, property: "s", agreement: "c", tenant: "t2", room: "x", amount: "20" }, e);
  assert.deepEqual(abroad.bills.map(b => [b.property, b.amount, !!b.cancelled]), [["p", 150000, true], ["s", 2000, false]]);
  // Payments stay on the bill. A share can go up, or down to what was paid.
  for (const [amount, left] of [["200000", 140000], ["60000", 0]])
    assert.equal(ledger(cost(paying(60000), { ...fields, amount }, e), today).charges[0].left, left);
  for (const less of [{ amount: "59999" }, { responsibility: "Landlord" }, { direct: true }, { agreement: "b", tenant: "t2", room: "r2" }])
    assert.throws(() => cost(paying(60000), { ...fields, ...less }, e), /already paid more/);
  const refunded = paying(60000);
  refunded.entries[0].voided = "Mistake";
  assert.ok(cost(refunded, { ...fields, responsibility: "Landlord" }, e).bills[0].cancelled);
});

test("the landlord can take a share of a cost, and covers what tenants don't", () => {
  const amounts = (...args) => divideCost(...args).map(s => [s.agreement, s.amount]);
  assert.deepEqual(amounts("900000", "VND", ["a", "b"], true), [["landlord", 300000], ["a", 300000], ["b", 300000]]);
  assert.deepEqual(amounts("900000", "VND", ["a", "b"], false), [["a", 450000], ["b", 450000]]);
  // An amount that can't be shared equally costs the landlord more, never less.
  assert.deepEqual(amounts("100001", "VND", ["a", "b"], true), [["landlord", 33334], ["a", 33334], ["b", 33333]]);
  assert.deepEqual(amounts("10.00", "USD", ["a", "b"], true), [["landlord", 334], ["a", 333], ["b", 333]]);
  const typed = { a: "200000", b: "100000" };
  assert.deepEqual(amounts("900000", "VND", ["a", "b"], true, typed), [["landlord", 600000], ["a", 200000], ["b", 100000]]);
  // Without the landlord, typed shares cover the whole cost.
  assert.throws(() => divideCost("900000", "VND", ["a", "b"], false, typed), /add up/);
  for (const parts of [{ a: "900000", b: "1" }, { a: "800000", b: "100000" }, { a: "200000", b: "0" }])
    assert.throws(() => divideCost("900000", "VND", ["a", "b"], true, parts), /less than the total/);
  // The landlord can pay alone, but somebody has to.
  assert.deepEqual(amounts("900000", "VND", [], true), [["landlord", 900000]]);
  assert.throws(() => divideCost("900000", "VND", [], false), /at least one person/);
});

test("a tenant share waits to be billed until a bill covers it, and again if that bill is cancelled", () => {
  const shared = { responsibility: "Shared", share: "50000", agreement: "a", tenant: "t", room: "r" };
  const rented = { ...portfolio(), agreements: [lease] };
  const waiting = db => db.expenses.filter(e => matchesExpense(db, e, "To bill tenant", today, [])).length;
  // Without an agreement there is nobody to bill, until an edit adds one.
  let db = cost(rented, { ...shared, agreement: "" });
  assert.deepEqual([waiting(db), db.bills.length], [1, 0]);
  assert.equal(matchesExpense(db, db.expenses[0], "Paid by landlord", today, []), true);
  db = cost(db, { ...shared, billDue: "2027-01-15" }, db.expenses[0]);
  assert.deepEqual([waiting(db), db.bills.length, db.bills[0].due], [0, 1, "2027-01-15"]);
  assert.equal(cost(db, { ...shared, title: "Roof tiles" }, db.expenses[0]).bills.length, 1);
  db.bills[0].cancelled = today;
  assert.equal(waiting(db), 1);
  // Other edits leave a cancelled bill cancelled. Correcting the share bills the new amount.
  assert.equal(waiting(cost(db, { ...shared, title: "Roof tiles" }, db.expenses[0])), 1);
  const corrected = cost(db, { ...shared, share: "40000" }, db.expenses[0]);
  assert.deepEqual([waiting(corrected), corrected.bills.at(-1).amount], [0, 40000]);
  assert.equal(waiting(reimbursement(db, db.expenses[0], "a", today, "owner")), 0);
  // The tenant pays the full amount, unless they pay the supplier themselves.
  const tenant = { ...shared, responsibility: "Tenant", share: "" };
  assert.equal(cost(rented, tenant).bills[0].amount, 150000);
  const direct = cost(rented, { ...tenant, direct: true });
  assert.equal(direct.bills.length, 0);
  assert.equal(cost(direct, tenant, direct.expenses[0]).bills.length, 1);
  assert.equal(cost(rented, { ...shared, responsibility: "Landlord" }).bills.length, 0);
  assert.equal(waiting(voidExpense(db, db.expenses[0].id, "Duplicate", "owner", today)), 0);
  assert.equal(waiting(cost(portfolio(), {})), 0);
  assert.equal(waiting(cost(portfolio(), { responsibility: "Tenant", direct: true })), 0);
  assert.equal(toBill(db, { ...db.expenses[0], share: 0 }), false);
});

test("the landlord's part is always paid, and the tenant's part stays unpaid until they pay", () => {
  const rented = { ...portfolio(), agreements: [lease] };
  const place = { agreement: "a", tenant: "t", room: "r", paid: false };
  const status = (db, day = today) => expenseStatus(db.expenses[0], day, ledger(db, day).charges);
  const matches = (db, filter) => matchesExpense(db, db.expenses[0], filter, today, ledger(db, today).charges);
  const landlord = cost(rented, { paid: false });
  assert.deepEqual([landlord.expenses[0].paid, status(landlord)], [today, "Paid by landlord"]);
  assert.throws(() => cost(rented, { date: "" }), /payment date/);

  for (const fields of [{ responsibility: "Shared", share: "50000" }, { responsibility: "Tenant" }]) {
    let db = cost(rented, { ...place, ...fields, billDue: "2027-01-15" });
    const { share } = db.expenses[0];
    // The landlord paid the supplier in full, so the whole cost counts now and the share comes back later.
    assert.equal(flow(db).get("VND").net, -150000);
    assert.deepEqual([status(db), status(db, "2027-01-08"), status(db, "2027-01-16")], ["Unpaid", "Due soon", "Overdue"]);
    assert.deepEqual(["Unpaid", "Paid by landlord", "Paid by tenant"].map(f => matches(db, f)), [true, true, false]);
    const pay = amount => ({ ...db, entries: [{ id: "e", kind: "Bill", agreement: "a", currency: "VND", amount, date: today,
      created: 1, target: db.bills[0].id + ":a" }] });
    const part = pay(share - 1);
    assert.equal(status(part), "Unpaid");
    // The total is what tenants still owe, billed or not. Paid shares and voided expenses add nothing.
    const owed = db => expenseTotals(db.expenses, ledger(db, today).charges).owed.map(e => [e.currency, e.amount]);
    assert.deepEqual([owed(db), owed(part), owed(pay(share))], [[["VND", share]], [["VND", 1]], []]);
    const unbilled = { ...db, bills: [{ ...db.bills[0], cancelled: today }] };
    assert.deepEqual(owed(unbilled), [["VND", share]]);
    assert.deepEqual(owed(voidExpense(unbilled, db.expenses[0].id, "Duplicate", "owner", today)), []);
    assert.equal(payment(part.expenses[0], ledger(part, today).charges).partial, true);
    db = pay(share);
    assert.equal(status(db), "Paid by tenant");
    assert.deepEqual(["Unpaid", "Paid by landlord", "Paid by tenant"].map(f => matches(db, f)), [false, true, true]);
    // Voiding the payment or cancelling the bill leaves the share unpaid again.
    assert.equal(status({ ...db, entries: [{ ...db.entries[0], voided: "Duplicate" }] }), "Unpaid");
    assert.equal(status({ ...db, entries: [], bills: [{ ...db.bills[0], cancelled: today }] }), "Unpaid");
  }

  // A tenant who pays the supplier has no bill, so the cost is paid as soon as it's recorded.
  const direct = { ...place, responsibility: "Tenant", direct: true };
  const saved = cost(rented, direct);
  assert.deepEqual([saved.expenses[0].paid, status(saved)], [today, "Paid by tenant"]);
  // Ones saved as unpaid before this rule stay unpaid until they are edited.
  const old = { ...saved, expenses: [{ ...saved.expenses[0], paid: "" }] };
  assert.equal(status(old), "Unpaid");
  assert.equal(status(cost(old, direct, old.expenses[0])), "Paid by tenant");
});

test("editing a request records which fields changed", () => {
  const save = (db, fields, item = {}) => workRecord(db, "Request", item,
    { ...values, room: "r", tenant: "t", agreement: "a", priority: "Normal", ...item, ...fields }, "owner", today);
  let db = save({ ...portfolio(), agreements: [lease] }, {});
  db = save(db, { title: "Leak", priority: "High", due: today, assignee: "Sam", description: "Kitchen", photos: ["x"] }, db.requests[0]);
  assert.deepEqual(db.requests[0].timeline.map(e => e.changes), [undefined, [["title", "Roof", "Leak"], ["due", "", today],
    ["priority", "Normal", "High"], ["assignee", "", "Sam"], ["description"], ["photos"]]]);
  // Saving without a change adds nothing to the timeline.
  assert.equal(save(db, {}, db.requests[0]).requests[0].timeline.length, 2);
});

test("requests sort by due date, priority or age, and finished ones by when they were done", t => {
  const row = (id, created, fields) => ({ id, created, status: "New", priority: "Normal", due: "", timeline: [{ at: created, status: "New" }], ...fields });
  const done = (id, created, at, fields) => row(id, created, { status: "Completed",
    timeline: [{ at: created, status: "New" }, { at, status: "Completed" }], ...fields });
  const rows = [
    // Finished last, but due first. Its later cost doesn't count as finishing it again.
    done("done first", 1, 20, { due: "2026-01-01", timeline: [{ at: 1, status: "New" }, { at: 20, status: "Completed" }, { at: 90, status: "Completed" }] }),
    done("done last", 2, 30, { due: "2026-06-01" }),
    // Finished, reopened and finished again.
    done("done again", 3, 25, { timeline: [{ at: 3, status: "Completed" }, { at: 24, status: "New" }, { at: 25, status: "Completed" }] }),
    row("later", 4, { due: "2027-03-01", priority: "Low" }),
    row("soon", 5, { due: "2027-01-01" }),
    row("soon high", 6, { due: "2027-01-01", priority: "High" }),
    row("urgent", 7, { priority: "Urgent", status: "In progress" }),
    row("tenant", 8),
    row("no priority", 9, { priority: undefined }),
  ];
  const ids = sort => sortRequests(rows, sort).map(r => r.id);
  const finished = ["done last", "done again", "done first"];
  const original = rows.map(r => r.id);
  assert.deepEqual(ids(), ["soon high", "soon", "later", "urgent", "no priority", "tenant", ...finished]);
  assert.deepEqual(ids("Priority"), ["urgent", "soon high", "soon", "no priority", "tenant", "later", ...finished]);
  assert.deepEqual(ids("Newest"), ["no priority", "tenant", "urgent", "soon high", "soon", "later", ...finished]);
  assert.deepEqual(rows.map(r => r.id), original);
  // The buttons on the card record the times this relies on.
  t.mock.timers.enable({ apis: ["Date"], now: 1000 });
  let db = { ...portfolio(), requests: [row("a", 1), row("b", 2), row("c", 3)] };
  for (const [id, status] of [["c", "Completed"], ["b", "Completed"], ["a", "Completed"], ["c", "New"], ["c", "Completed"]]) {
    db = requestStatus(db, id, status, "owner");
    t.mock.timers.tick(1000);
  }
  assert.deepEqual(sortRequests(db.requests).map(r => r.id), ["c", "a", "b"]);
});

test("expenses sort by date, amount within a currency, or what is due next", () => {
  const row = (id, created, fields) => ({ id, created, currency: "VND", amount: 100, share: 0, incurred: "2026-12-01", paid: "2026-12-01", due: "", ...fields });
  const rows = [
    row("old", 1, { paid: "2026-11-01", amount: 900 }),
    // Paid late, so its passed due date no longer matters.
    row("paid", 2, { due: "2026-01-01" }),
    row("same day", 3),
    row("dollars", 4, { currency: "USD", amount: 500, paid: "2026-12-05" }),
    row("invoice", 5, { paid: "", due: "2027-01-10", incurred: "2026-12-20", amount: 300 }),
    row("no due date", 6, { paid: "", incurred: "2026-12-10" }),
    // The landlord has paid these, but tenants owe a share. Its due date and payment are on the bill.
    row("billed", 7, { share: 50, paid: "2026-12-02" }),
    row("settled", 8, { share: 50, paid: "2026-12-03", amount: 200 }),
    row("not billed", 9, { share: 50, paid: "2026-12-04" }),
    row("voided", 10, { voided: "Duplicate", paid: "", due: "2026-01-01", incurred: "2026-12-15", amount: 9999 }),
  ];
  const charges = [{ expense: "billed", due: "2027-01-02", amount: 50, left: 20 }, { expense: "settled", due: "2026-12-10", amount: 50, left: 0 }];
  const ids = sort => sortExpenses(rows, sort, charges).map(e => e.id);
  const original = rows.map(e => e.id);
  const newest = ["invoice", "voided", "no due date", "dollars", "not billed", "settled", "billed", "same day", "paid", "old"];
  assert.deepEqual(ids(), newest);
  // An order saved for another page falls back to the default.
  assert.deepEqual(ids("Priority"), newest);
  assert.deepEqual(ids("Highest amount"), ["dollars", "old", "invoice", "settled", "no due date", "not billed", "billed", "same day", "paid", "voided"]);
  assert.deepEqual(ids("Due date"), ["billed", "invoice", "no due date", "not billed", "dollars", "settled", "same day", "paid", "old", "voided"]);
  assert.deepEqual(rows.map(e => e.id), original);
});

test("expenses link to a request in the same place, and both timelines record a move", () => {
  const request = (id, fields) => ({ id, property: "p", room: "r", tenant: "", agreement: "", currency: "VND",
    title: id, status: "New", created: 1, timeline: [], ...fields });
  let db = { ...portfolio(), agreements: [lease], requests: [request("done", { status: "Completed", created: 9 }), request("tap"),
    request("desk", { tenant: "t", created: 2 }), request("roof", { room: "" }), request("no", { status: "Declined" }), request("away", { property: "s", room: "" })] };
  const ids = place => linkableRequests(db, place).map(r => r.id);
  assert.deepEqual(ids({ property: "p", room: "r" }), ["desk", "tap", "done"]);
  assert.deepEqual(ids({ property: "p", room: "r", tenant: "other" }), ["tap", "done"]);
  assert.deepEqual(ids({ property: "p", agreement: "a" }), ["desk", "tap", "done"]);
  assert.deepEqual(ids({ property: "p" }), ["desk", "tap", "roof", "done"]);
  assert.deepEqual(ids({ property: "" }), []);
  assert.ok(ids({ property: "p", room: "r", request: "no" }).includes("no"));

  db = cost(db, { room: "r" });
  const actions = id => db.requests.find(r => r.id === id).timeline.map(e => e.action);
  const link = request => { db = cost(db, { room: "r", request }, db.expenses[0]); };
  link("tap");
  link("tap");
  link("desk");
  link("");
  assert.deepEqual(actions("tap"), ["Expense linked", "Expense updated", "Expense unlinked"]);
  assert.deepEqual(actions("desk"), ["Expense linked", "Expense unlinked"]);
  assert.deepEqual(db.expenses[0].history.map(h => h.changes), [undefined, [["request", "", "tap"]],
    [["request", "tap", "desk"]], [["request", "desk", ""]]]);
  assert.throws(() => link("roof"), /Check the property/);
  assert.throws(() => link("away"), /Check the property/);

  // A cancelled agreement can't take new records, so its requests don't pass it on.
  const asked = { agreement: "a" };
  assert.equal(requestLease(db, asked), lease);
  assert.equal(requestLease({ ...db, agreements: [{ ...lease, cancelled: today }] }, asked), undefined);
});

test("a request's timeline includes its costs and shows each save once", t => {
  t.mock.timers.enable({ apis: ["Date"], now: 1000000 });
  let db = { ...portfolio(), agreements: [lease], requests: ["desk", "tap"].map(id => ({ id, property: "p", room: "r", tenant: "",
    agreement: "", currency: "VND", title: id, status: "New", created: 1, timeline: [{ at: 1, action: "Created", status: "New" }] })) };
  const step = change => { db = change(db); t.mock.timers.tick(60000); };
  const rows = id => requestTimeline(db, db.requests.find(r => r.id === id));
  const shared = { room: "r", tenant: "t", agreement: "a", title: "Parts", responsibility: "Shared", share: "50000" };
  step(db => cost(db, { room: "r" }));
  step(db => cost(db, { room: "r", request: "desk" }, db.expenses[0]));
  step(db => cost(db, { room: "r", request: "desk", amount: "80000" }, db.expenses[0]));
  step(db => cost(db, { ...shared, request: "desk" }));
  step(db => voidExpense(db, db.expenses[0].id, "Duplicate", "owner", today));
  assert.deepEqual(rows("desk").map(e => [e.action, e.cost, e.changes || []]), [
    ["Created", undefined, []],
    ["Expense added", "Roof", []],
    ["Expense linked", "Roof", []],
    ["Expense updated", "Roof", [["amount", "150000 VND", "80000 VND"]]],
    ["Expense added", "Parts", []],
    ["Billed to tenant", "Parts", []],
    ["Expense voided", "Roof", []],
  ]);
  assert.equal(rows("desk").at(-1).note, "Duplicate");
  // A cost that moves takes its own history along. Both requests keep the move.
  step(db => cost(db, { ...shared, request: "tap" }, db.expenses[1]));
  assert.deepEqual(rows("desk").at(-1).changes, [["request", "desk", "tap"]]);
  assert.equal(rows("desk").some(e => e.action === "Billed to tenant"), false);
  assert.deepEqual(rows("tap").map(e => e.action), ["Created", "Expense added", "Billed to tenant", "Expense linked"]);
  // Costs saved before changes were recorded still show what the request knows.
  db = { ...db, expenses: db.expenses.map(({ history, ...e }) => e) };
  assert.deepEqual(rows("tap").map(e => e.action), ["Created", "Expense linked"]);
});

test("a request has its own date, and costs take theirs from it", () => {
  const place = { room: "r", tenant: "t", agreement: "a" };
  const save = (db, date, item = {}) => workRecord(db, "Request", item, { ...values, ...item, ...place, date }, "owner", today);
  const start = { ...portfolio(), agreements: [{ ...lease, start: "2026-01-01" }] };
  for (const date of ["", undefined, "2026-12-30"]) assert.throws(() => save(start, date), /request date/);
  let db = save(start, "2026-12-20");
  const [request] = db.requests;
  assert.equal(request.date, "2026-12-20");

  // Paid later, but it belongs to the day of the request. So does the tenant's bill.
  const shared = { ...place, request: request.id, responsibility: "Tenant" };
  db = cost(db, shared);
  const dates = db => [db.expenses[0].incurred, db.expenses[0].paid, db.bills[0].start, db.bills[0].end];
  assert.deepEqual(dates(db), ["2026-12-20", today, "2026-12-20", "2026-12-20"]);
  const [e] = db.expenses;
  assert.deepEqual(dates(cost(db, { ...shared, date: "2026-12-27" }, e)), ["2026-12-20", "2026-12-27", "2026-12-20", "2026-12-20"]);
  // Correcting the request's date moves both, and only the request logs it.
  const moved = save(db, "2026-12-18", db.requests[0]);
  assert.deepEqual(dates(moved), ["2026-12-18", today, "2026-12-18", "2026-12-18"]);
  assert.deepEqual(moved.requests[0].timeline.at(-1).changes, [["date", "2026-12-20", "2026-12-18"]]);
  assert.deepEqual(moved.expenses[0].history, e.history);
  // Costs saved with their own expense date keep it, and so do bills whose dates were changed. Voided costs are final.
  const own = { ...db, expenses: [{ ...e, incurred: "2026-12-22" }] };
  assert.deepEqual(dates(save(own, "2026-12-18", db.requests[0])), ["2026-12-22", today, "2026-12-20", "2026-12-20"]);
  assert.equal(cost(own, { ...shared, title: "Roof tiles" }, own.expenses[0]).expenses[0].incurred, "2026-12-22");
  const edited = { ...db, bills: [{ ...db.bills[0], start: "2026-12-01" }] };
  assert.deepEqual(dates(save(edited, "2026-12-18", db.requests[0])), ["2026-12-18", today, "2026-12-01", "2026-12-20"]);
  const voided = { ...db, bills: [], expenses: [{ ...e, voided: "Typo" }] };
  assert.deepEqual(save(voided, "2026-12-18", db.requests[0]).expenses, voided.expenses);

  // Someone who moved in after the request can share a cost paid since then, but not one paid before that.
  const later = { ...lease, id: "b", room: "rb", tenant: "tb", start: "2026-12-25" };
  const joined = { ...save(start, "2026-12-20"), rooms: [...start.rooms, { id: "rb", property: "p" }],
    tenants: [{ id: "t" }, { id: "tb" }], agreements: [...start.agreements, later] };
  const both = { ...shared, request: joined.requests[0].id, payers: ["a", "b"] };
  assert.deepEqual(cost(joined, both).bills[0].shares.map(s => s.agreement), ["a", "b"]);
  assert.throws(() => cost(joined, { ...both, date: "2026-12-22" }), /Check the property/);

  // Unlinked costs go back to their payment date. Provider invoices and repeating expenses bring their own date.
  assert.equal(costDate(db, e, { request: "", date: today }), today);
  assert.equal(costDate(db, {}, { incurred: "2026-11-30", date: today }), "2026-11-30");
  assert.equal(costDate(db, { id: "x", incurred: "2026-11-30", paid: "" }, { date: today }), "2026-11-30");

  // Older requests only have the day they were added. Saving one without changes doesn't log a new date.
  const created = new Date(2026, 11, 4, 23).getTime();
  const { date, ...older } = { ...request, created };
  assert.equal(requestDate(older), "2026-12-04");
  assert.equal(save({ ...start, requests: [older] }, "2026-12-04", older).requests[0].timeline.length, 1);
  assert.deepEqual(sortRequests([{ ...request, id: "late", created: 2 }, { ...request, id: "new", date: today, created: 1 }], "Newest").map(r => r.id), ["new", "late"]);
});

test("repeating expenses are suggested once, return to their first day, and can be skipped or stopped", () => {
  let db = cost(portfolio(), { repeat: "Monthly", incurred: "2026-12-31" });
  const next = (db, day) => repeatsDue(db, day).map(r => r.next);
  assert.deepEqual(next(db, "2027-01-23"), []);
  assert.deepEqual(next(db, "2027-01-24"), ["2027-01-31"]);
  const record = (db, day) => {
    const [row] = repeatsDue(db, day);
    return workRecord(db, "Expense", {}, { ...values, ...repeatDefaults(db, row, day), amount: "150000" }, "owner", day);
  };
  db = record(db, "2027-01-31");
  assert.equal(db.expenses[1].paid, "2027-01-31");
  assert.equal(db.expenses[1].series, db.expenses[0].id);
  assert.deepEqual(next(db, "2027-02-28"), ["2027-02-28"]);
  db = record(db, "2027-02-28");
  assert.deepEqual(next(db, "2027-03-31"), ["2027-03-31"]);
  const [{ expense, next: skipped }] = repeatsDue(db, "2027-03-31");
  const after = changeRepeat(db, expense, { skipped }, "owner");
  assert.deepEqual(next(after, "2027-03-31"), []);
  assert.deepEqual(next(after, "2027-04-30"), ["2027-04-30"]);
  assert.deepEqual(next(changeRepeat(db, expense, { repeat: "" }, "owner"), "2027-04-30"), []);
  assert.deepEqual(next({ ...db, properties: [{ id: "p", archived: true }] }, "2027-04-30"), []);
  assert.deepEqual(next(voidExpense(db, expense.id, "Duplicate", "owner", today), "2027-02-28"), ["2027-02-28"]);
  const yearly = cost(portfolio(), { repeat: "Yearly", date: "2024-02-29" });
  assert.deepEqual(next(yearly, "2025-02-28"), ["2025-02-28"]);
});

test("cash movements are signed and ignore deposits that were only kept or applied", () => {
  const moved = kind => cashMovement({ kind, amount: 100 });
  assert.deepEqual(["Rent", "Bill", "Received", "Returned", "Refund", "Deducted", "Applied"].map(moved), [100, 100, 100, -100, -100, 0, 0]);
  assert.equal(cashMovement({ kind: "Rent", amount: 100, voided: "Duplicate" }), 0);
  assert.deepEqual([1, -1, 0].map(direction), ["Money in", "Money out", "No money moved"]);
});

test("service only sends scoped input and projects the response", async () => {
  const owner = crypto.randomUUID(), token = crypto.randomUUID();
  const env = { NEXT_PUBLIC_SUPABASE_URL: "https://example.test", SUPABASE_SECRET_KEY: "fake" };
  const send = input => tenantResponse(new Request("https://example.test", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
  }), env, async (_, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.account_id, owner);
    assert.notEqual(body.link_hash, token);
    assert.equal(body.submission.status, undefined);
    return Response.json({ requests: [{ status: "New", title: "Bed", created: 1, note: "private" }] });
  });
  assert.equal((await send({ owner, token, submission: {} })).status, 400);
  const res = await send({ owner, token, submission: { title: "Bed", key: crypto.randomUUID(),
    description: "", category: "Purchase", status: "Completed" } });
  assert.deepEqual(await res.json(), [{ status: "New", title: "Bed", created: 1 }]);
});

test("portal SQL isolates links, deduplicates, checks revocation and preserves revisions", async () => {
  const pg = new PGlite();
  try {
    await pg.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;`);
    for (const name of ["001_portfolios","005_currency","007_record_lifecycle","008_requests"])
      await pg.exec(await readFile("supabase/migrations/" + name + ".sql", "utf8"));
    const owner = crypto.randomUUID(), hash = "a".repeat(64);
    const db = cost(portfolio(), {});
    db.agreements = [{ ...lease, portal: { hash, expires: Date.now() + 60000 } }];
    await pg.query("insert into auth.users values ($1)", [owner]);
    await pg.query("insert into portfolios(owner,data) values ($1,$2)", [owner, JSON.stringify(db)]);
    const call = async (input = null, secret = hash) => (await pg.query("select tenant_requests($1,$2,$3) as result",
      [owner, secret, input && JSON.stringify(input)])).rows[0].result;
    await pg.exec("set role anon");
    await assert.rejects(call(), /permission denied/);
    await pg.exec("set role authenticated");
    await assert.rejects(call(), /permission denied/);
    await pg.exec("set role service_role");
    assert.equal(await call(null, "b".repeat(64)), null);
    const input = { key: "one", title: "Repair", category: "Repair", description: "sink" };
    assert.equal((await call(input)).requests.length, 1);
    const [row] = (await call(input)).requests;
    assert.deepEqual(Object.keys(row).sort(), ["created", "status", "title"]);
    await pg.exec("reset role");
    const { revision, data } = (await pg.query("select * from portfolios")).rows[0];
    assert.equal(revision, 2);
    const save = doc => pg.query("update portfolios set data=$1", [JSON.stringify(doc)]);
    await assert.rejects(save(db), /Invalid work history/);
    data.requests[0].status = "Completed";
    data.requests[0].title = "private edit";
    await save(data);
    assert.deepEqual((await call()).requests[0], { ...row, status: "Completed" });
    const invoiced = cost(data, { request: data.requests[0].id, category: "Repair", agreement: "a", room: "r",
      tenant: "t", responsibility: "Shared", share: "40000" });
    await save(invoiced);
    // The production rules must accept expense history, voids and repeats without a new migration.
    const kept = invoiced.expenses[0];
    const changed = voidExpense(cost(invoiced, { amount: "90", repeat: "Monthly", due: today }, kept), kept.id, "Duplicate", "owner", today);
    assert.equal(changed.expenses[0].history.length, 3);
    await save(changed);
    await assert.rejects(save({ ...invoiced, bills: [...invoiced.bills, { ...invoiced.bills[0], id: "duplicate" }] }),
      /Invalid expense reimbursement/);
    invoiced.agreements[0].portal = null;
    await save(invoiced);
    assert.equal(await call(), null);
    invoiced.expenses[0].property = "s";
    await assert.rejects(save(invoiced), /Invalid work links/);
    await save({ ...changed, agreements: invoiced.agreements,
      entries: [{ id: "refund", kind: "Refund", agreement: "a", currency: "VND", amount: 1, date: today, created: 1 }] });
  } finally { await pg.close(); }
});

test("the database keeps expense voids and history, whoever saves them", async () => {
  const pg = new PGlite();
  try {
    await pg.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid', true), '')::uuid$$;`);
    for (const name of ["001_portfolios","005_currency","007_record_lifecycle","008_requests"])
      await pg.exec(await readFile("supabase/migrations/" + name + ".sql", "utf8"));
    const owner = crypto.randomUUID(), manager = crypto.randomUUID(), hash = "c".repeat(64);
    const as = id => pg.query("select set_config('test.uid', $1, false)", [id]);
    const save = doc => pg.query("update portfolios set data=$1", [JSON.stringify(doc)]);
    const record = (db, fields, item = {}, actor = owner) =>
      workRecord(db, "Expense", item, { ...values, ...item, date: today, ...fields, amount: fields.amount || "150000" }, actor, today);
    const change = (db, fields, id = db.expenses[0].id) => ({ ...db, expenses: db.expenses.map(e => e.id === id ? { ...e, ...fields } : e) });
    const rejects = (doc, reason) => assert.rejects(save(doc), reason);

    // Expenses saved before this migration have no history and must stay editable.
    const old = record({ ...portfolio(), agreements: [{ ...lease, portal: { hash, expires: Date.now() + 60000 } }] }, {});
    delete old.expenses[0].history;
    await pg.query("insert into auth.users values ($1)", [owner]);
    await pg.query("insert into portfolios(owner,data) values ($1,$2)", [owner, JSON.stringify(old)]);
    await pg.exec(await readFile("supabase/migrations/009_expense_records.sql", "utf8"));
    await as(owner);
    await save(old);
    await rejects(change(old, { amount: 1 }), /Invalid expense history/);
    let db = record(old, { amount: "90000", repeat: "Monthly" }, old.expenses[0]);
    assert.equal(db.expenses[0].history.length, 1);
    await save(db);

    // Managers can edit under their own ID only.
    await as(manager);
    await rejects(record(db, { amount: "80000" }, db.expenses[0], owner), /Invalid expense history/);
    db = record(db, { amount: "80000" }, db.expenses[0], manager);
    await save(db);
    const [first, second] = db.expenses[0].history;
    for (const history of [[], [first], [second, first], [first, { ...second, actor: owner }], "none"])
      await rejects(change(db, { history }), /Invalid expense history/);
    await rejects(change(db, { paid: "" }), /Invalid expense history/);

    // Reimbursement, repeats and tenant submissions still work.
    await as(owner);
    db = record(db, { responsibility: "Shared", share: "50000", agreement: "a", tenant: "t", room: "r" });
    const shared = db.expenses[1].id;
    await save(db);
    // Editing a billed cost updates its bill, or cancels it when the landlord takes over. Charging the tenant again adds one.
    for (const fields of [{ share: "60000" }, { responsibility: "Landlord", cancelReason: "Wrong" }, { responsibility: "Shared", share: "50000" }]) {
      db = record(db, fields, db.expenses[1]);
      await save(db);
    }
    assert.deepEqual(db.bills.map(b => [b.amount, !!b.cancelled]), [[60000, true], [50000, false]]);
    db = changeRepeat(db, db.expenses[0], { repeat: "" }, owner);
    await save(db);
    // Linking an expense to a request later, then unlinking it.
    db = workRecord(db, "Request", {}, { ...values, room: "r", tenant: "t", agreement: "a" }, owner, today);
    for (const request of [db.requests[0].id, ""]) {
      db = record(db, { amount: "80000", request, room: "r" }, db.expenses[0]);
      await save(db);
    }
    await rejects(change(db, { request: "missing" }), /Invalid expense request/);
    // So does sharing a request's cost with several tenants, changing their shares and cancelling the bill.
    db = { ...db, rooms: [...db.rooms, { id: "r2", property: "p", name: "2" }], tenants: [...db.tenants, { id: "t2", name: "Mia" }],
      agreements: [...db.agreements, { ...lease, id: "b", room: "r2", tenant: "t2" }] };
    db = record(db, { request: db.requests[0].id, room: "r", tenant: "t", agreement: "a", responsibility: "Shared", share: "90000", payers: ["a", "b"] });
    await save(db);
    // The same bill can go to one tenant and back to both.
    const { length } = db.bills;
    for (const payers of [["a"], ["a", "b"]]) {
      db = record(db, { share: "90000", payers }, db.expenses.at(-1));
      await save(db);
    }
    assert.equal(db.bills.length, length);
    let bill = db.bills.at(-1);
    assert.deepEqual(bill.shares.map(s => s.amount), [45000, 45000]);
    bill = { ...bill, amount: 60000, shares: bill.shares.map(s => ({ ...s, amount: 30000 })) };
    const swap = row => db.bills.map(b => b.id === row.id ? row : b);
    db = { ...db, bills: swap(bill), expenses: splitCost(db, db.expenses.at(-1).id, bill, owner) };
    await save(db);
    db = { ...db, bills: swap({ ...bill, cancelled: today, cancelReason: "Wrong" }), expenses: unsplitCost(db, bill.id, owner) };
    await save(db);
    await as("");
    const sent = await pg.query("select tenant_requests($1,$2,$3) as result", [owner, hash,
      JSON.stringify({ key: "one", title: "Tap", category: "Repair", description: "" })]);
    assert.equal(sent.rows[0].result.requests.length, 1);
    db = (await pg.query("select data from portfolios")).rows[0].data;

    // Voids need a reason, an event and no active tenant bill, and can't hide another change.
    await as(owner);
    const voided = voidExpense(db, db.expenses[0].id, "Duplicate", owner, today);
    await rejects(change(voided, { history: db.expenses[0].history }), /Invalid expense history/);
    for (const fields of [{ voided: " " }, { voided: true }, { voidDate: "" }, { amount: 1 }, { title: "Other" }])
      await rejects(change(voided, fields), /Invalid expense void/);
    const billed = { ...db, bills: db.bills.map(b => ({ ...b, cancelled: today, cancelReason: "Wrong" })) };
    const both = voidExpense(billed, shared, "Duplicate", owner, today);
    await rejects({ ...both, bills: db.bills }, /Cancel the linked bill/);
    await save(voided);
    await save(voidExpense({ ...voided, bills: billed.bills }, shared, "Duplicate", owner, today));

    // Once voided, nothing about the expense can change.
    const final = (await pg.query("select data from portfolios")).rows[0].data;
    for (const fields of [{ voided: "" }, { voided: undefined }, { voided: "Another reason" }, { amount: 1 }, { history: [] }])
      await rejects(change(final, fields), /Voids cannot be reversed/);
    await rejects({ ...final, expenses: final.expenses.slice(1) }, /Invalid work history/);
    await save({ ...final, properties: final.properties.map(p => ({ ...p, name: "Renamed" })) });
  } finally { await pg.close(); }
});
