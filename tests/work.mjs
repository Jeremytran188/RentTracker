import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { withCurrencies, currencyLocked } from "../app/currency.mjs";
import { canDelete } from "../app/record-lifecycle.mjs";
import { ledger } from "../app/ledger.mjs";
import { cashFlow, cashMovement, direction } from "../app/cash-flow.mjs";
import { acceptViewing, changeRepeat, deadline, expenseStatus, expenseTotals, inventoryPurchase, missingProvider,
  reimbursement, repeatDefaults, repeatsDue, voidExpense, workRecord } from "../app/work.mjs";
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
  incurred: today, date: today, responsibility: "Landlord" };
const flow = db => cashFlow(db.entries, db.expenses, row => row.currency || lease.currency);
const cost = (db, fields, e = {}) => workRecord(db, "Expense", e, { ...values, ...fields }, "owner", today);

test("property maintenance without rentals, paid vs unpaid, direct payments and independent currencies", () => {
  let db = cost(portfolio(), {});
  assert.equal(db.expenses[0].tenant, "");
  assert.equal(currencyLocked(db, "p"), true);
  assert.equal(canDelete(db, "properties", "p"), false);
  db = cost(db, { paid: false });
  db = cost(db, { responsibility: "Tenant", direct: true });
  db = cost(db, { property: "s", amount: "8.99" });
  assert.deepEqual([...flow(db)].map(([currency, { net }]) => [currency, net]), [["VND", -150000], ["USD", -899]]);
  const { paid, unpaid, direct } = expenseTotals(db.expenses);
  assert.deepEqual([paid.length, unpaid.length, direct.length], [2, 1, 1]);
  assert.equal(db.bills.length, 0);
  assert.throws(() => cost(db, { property: "s", room: "r" }));
  db = cost(db, { room: "r", category: "Purchase" });
  db = inventoryPurchase(db, db.expenses.at(-1), "Fan", today, "owner");
  assert.equal(db.rooms[0].inventoryTemplate[0].name, "Fan");
  assert.equal(db.requests.length, 0);
});

test("conditional viewing, deadlines, inventory and shared costs require a separate explicit bill", async () => {
  let db = workRecord(portfolio(), "Request", {}, { ...values, title: "Bed", category: "Purchase",
    stage: "Viewing", conditional: true, room: "r", status: "New", due: today, estimate: "100000" }, "owner", today);
  const id = db.requests[0].id;
  assert.equal(deadline(db.requests[0], today), "");
  db = acceptViewing({ ...db, agreements: [lease] }, lease, [id], "owner");
  assert.equal(deadline(db.requests[0], today), "Due soon");
  assert.equal((await digest({ data: db, today, options: { requests: true }, scheduled: true })).target, "requests");
  assert.match((await email(db, today, "en", "https://example.test")).text, /Request deadlines/);
  db = inventoryPurchase(db, db.requests[0], "Bed", today, "owner");
  assert.equal(db.agreements[0].inventory[0].name, "Bed");
  const options = { request: id, agreement: "a", tenant: "t", room: "r", responsibility: "Shared", share: "50000" };
  assert.throws(() => cost(db, { ...options, share: "150000" }));
  db = cost(db, options);
  db = cost(db, { ...options, amount: "80000" });
  assert.equal(db.bills.length, 0);
  assert.equal(db.requests[0].timeline.length, 5);
  db = reimbursement(db, db.expenses[0], "a", today);
  assert.equal(ledger(db, today).charges[0].left, 50000);
  assert.throws(() => reimbursement(db, db.expenses[0], "a", today));
  assert.throws(() => cost(db, { ...options, share: "40000" }, db.expenses[0]));
  db.entries = ["Rent","Bill","Received","Applied"].map(kind => ({ agreement: "a", kind, amount: 50000, date: today }));
  // Rent, bill and applied deposit count. The deposit received doesn't.
  assert.equal(flow(db).get("VND").net, 150000 - 230000);
  assert.equal(deadline({ ...db.requests[0], status: "Completed" }, today), "");
});

test("expenses keep each change, and voiding needs a reason and leaves totals", () => {
  let db = cost(portfolio(), { paid: false, due: "2026-12-28" });
  assert.equal(expenseStatus(db.expenses[0], today), "Overdue");
  assert.equal(expenseStatus({ ...db.expenses[0], due: "2027-01-05" }, today), "Due soon");
  assert.equal(expenseStatus({ ...db.expenses[0], due: "2027-01-06" }, today), "Unpaid");
  db = cost(db, { due: "2026-12-28", amount: "50000" }, db.expenses[0]);
  const [created, edited] = db.expenses[0].history;
  assert.equal(created.action, "Created");
  assert.deepEqual(edited.changes, [["amount", "150000 VND", "50000 VND"], ["paid", "", today]]);
  assert.equal(edited.actor, "owner");
  const same = cost(db, { due: "2026-12-28", amount: "50000" }, db.expenses[0]);
  assert.equal(same.expenses[0].history.length, 2);
  const { id } = db.expenses[0];
  assert.throws(() => voidExpense(db, id, " ", "owner", today), /reason/);
  db = voidExpense(db, id, "Duplicate", "owner", today);
  assert.equal(expenseStatus(db.expenses[0], today), "Voided");
  assert.equal(db.expenses[0].history.at(-1).action, "Voided");
  assert.equal(flow(db).size, 0);
  assert.throws(() => cost(db, {}, db.expenses[0]), /voided/);
  assert.throws(() => voidExpense(db, id, "Again", "owner", today), /voided/);
  let shared = cost({ ...portfolio(), agreements: [lease] }, { responsibility: "Shared", share: "50000", agreement: "a", tenant: "t", room: "r" });
  shared = reimbursement(shared, shared.expenses[0], "a", today, "owner");
  assert.throws(() => voidExpense(shared, shared.expenses[0].id, "Duplicate", "owner", today), /linked bill/);
  shared.bills[0].cancelled = true;
  assert.ok(voidExpense(shared, shared.expenses[0].id, "Duplicate", "owner", today).expenses[0].voided);
});

test("a bill has one provider expense, and is flagged until it has one or needs none", () => {
  const bill = { id: "b", property: "p", currency: "VND", amount: 90000, shares: [] };
  let db = { ...portfolio(), bills: [bill] };
  assert.equal(missingProvider(db, bill), true);
  assert.equal(missingProvider(db, { ...bill, provider: "none" }), false);
  assert.equal(missingProvider(db, { ...bill, expense: "e" }), false);
  assert.throws(() => cost(db, { bill: "b", property: "s" }));
  db = cost(db, { bill: "b", category: "Utilities" });
  assert.equal(missingProvider(db, bill), false);
  assert.throws(() => cost(db, { bill: "b" }), /already/);
  db = cost(db, { bill: "b", amount: "80000", category: "Utilities" }, db.expenses[0]);
  db = voidExpense(db, db.expenses[0].id, "Wrong bill", "owner", today);
  assert.equal(missingProvider(db, bill), true);
  assert.equal(cost(db, { bill: "b" }).expenses.length, 2);
});

test("repeating expenses are suggested once, return to their first day, and can be skipped or stopped", () => {
  let db = cost(portfolio(), { repeat: "Monthly", incurred: "2026-12-31", paid: false });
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
  const yearly = cost(portfolio(), { repeat: "Yearly", incurred: "2024-02-29", date: "2024-02-29" });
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
    const spent = cost(data, { request: data.requests[0].id, category: "Repair", agreement: "a", room: "r",
      tenant: "t", responsibility: "Shared", share: "40000" });
    const invoiced = reimbursement(spent, spent.expenses.at(-1), "a", today);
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
    db = reimbursement(db, db.expenses[1], "a", today, owner);
    await save(db);
    db = changeRepeat(db, db.expenses[0], { repeat: "" }, owner);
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
