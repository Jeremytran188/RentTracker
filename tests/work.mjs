import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { withCurrencies, currencyLocked } from "../app/currency.mjs";
import { canDelete } from "../app/record-lifecycle.mjs";
import { ledger } from "../app/ledger.mjs";
import { acceptViewing, cashFlow, deadline, inventoryPurchase, reimbursement, workRecord } from "../app/work.mjs";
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
const cost = (db, fields, e = {}) => workRecord(db, "Expense", e, { ...values, ...fields }, "owner", today);

test("property maintenance without rentals, paid vs unpaid, direct payments and independent currencies", () => {
  let db = cost(portfolio(), {});
  assert.equal(db.expenses[0].tenant, "");
  assert.equal(currencyLocked(db, "p"), true);
  assert.equal(canDelete(db, "properties", "p"), false);
  db = cost(db, { paid: false });
  db = cost(db, { responsibility: "Tenant", direct: true });
  db = cost(db, { property: "s", amount: "8.99" });
  assert.deepEqual(cashFlow(db, {}).map(p => p.net), [-150000, -899]);
  assert.equal(cashFlow(db, { room: "r" })[0].spent, 0);
  assert.equal(cashFlow(db, { to: "2026-12-28" })[0].spent, 0);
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
  assert.equal(cashFlow(db, { room: "r" })[0].net, -130000);
  assert.equal(deadline({ ...db.requests[0], status: "Completed" }, today), "");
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
    await assert.rejects(save({ ...invoiced, bills: [...invoiced.bills, { ...invoiced.bills[0], id: "duplicate" }] }),
      /Invalid expense reimbursement/);
    invoiced.agreements[0].portal = null;
    await save(invoiced);
    assert.equal(await call(), null);
    invoiced.expenses[0].property = "s";
    await assert.rejects(save(invoiced), /Invalid work links/);
  } finally { await pg.close(); }
});
