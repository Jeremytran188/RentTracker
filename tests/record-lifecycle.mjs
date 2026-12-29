import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { empty, ledger, add, iso } from "../app/ledger.mjs";
import { roomStatuses } from "../app/room-status.mjs";
import { tenantDirectory } from "../app/tenant-directory.mjs";
import { roomOptions } from "../app/rental-workflows.mjs";
import { archiveWarnings, cancelAgreement, canDelete, logChange, logEdits, recover, recycle, retention,
  setArchived, unexpired, validateAgreement } from "../app/record-lifecycle.mjs";
import { purge } from "../app/api/cron/recycle-bin/purge.mjs";

const today = iso(new Date()), tomorrow = add(today, 2), past = add(today, -3);
const lease = { id: "a", tenant: "t", room: "r", start: tomorrow, end: "",
  terms: [{ start: tomorrow, due: tomorrow, frequency: "Monthly", amount: 15000 }] };
const db = { ...empty(), properties: [{ id: "p", currency: "USD" }, { id: "other", currency: "USD" }],
  rooms: [{ id: "r", name: "A", property: "p" }, { id: "s", name: "B", property: "other", archived: true }],
  tenants: [{ id: "t" }, { id: "free" }], agreements: [lease] };

test("activity captures multi-record saves and corrections without copying personal details", () => {
  const data = { ...db, tenants: [{ id: "t", name: "Private name" }],
    entries: [{ id: "e", agreement: "a", amount: 200 }] };
  const first = logEdits(empty(), data, "owner");
  assert.equal(first.activity.length, 7);
  assert.ok(first.activity.every(e => e.actor === "owner" && e.action === "Created"));
  assert.ok(!JSON.stringify(first.activity).includes("Private name"));
  const next = logEdits(first, { ...first, entries: [{ ...first.entries[0], voided: "Mistake" }] }, "manager");
  assert.equal(next.activity.length, 8);
  assert.equal(next.activity.at(-1).action, "Voided");
  assert.equal(next.activity.at(-1).actor, "manager");
  assert.deepEqual(logEdits(next, structuredClone(next), "owner"), next);
});

test("unused records move to the bin as a group and recover up to the 30-day boundary", () => {
  for (const [table, id] of [["properties","other"],["rooms","s"],["tenants","free"]]) {
    assert.throws(() => recycle(db, table, id, true), /owners/);
    const next = recycle(db, table, id, false, 100);
    assert.equal(next[table].length, 1);
    if (table === "properties") assert.deepEqual(next.rooms, [db.rooms[0]]);
    assert.throws(() => recover(next, id, true, 101), /Records changed/);
    assert.deepEqual(recover(next, id, false, 99 + retention), { ...db, trash: [] });
    assert.throws(() => recover(next, id, false, 100 + retention), /Records changed/);
    assert.deepEqual(unexpired(next, 100 + retention), []);
  }
  const missing = recycle(recycle(db, "rooms", "s"), "properties", "other");
  assert.throws(() => recover(missing, "s"), /property first/);
  const collision = recover(missing, "other");
  collision.rooms.push({ ...db.rooms[1], id: "new" });
  assert.throws(() => recover(collision, "s"), /room with that name/);
  assert.equal(db.rooms.length, 2);
});

test("history protects all three record types and reactivation requires restoration", () => {
  for (const [table, id] of [["properties","p"],["rooms","r"],["tenants","t"]]) {
    for (const end of ["", today, past]) {
      const data = { ...db, agreements: [{ ...lease, start: past, end }] };
      assert.throws(() => recycle(data, table, id), /owners/);
      if (end !== past) assert.throws(() => setArchived(data, table, id, true, today), /End current/);
      else {
        const archived = setArchived(data, table, id, true, today);
        assert.throws(() => validateAgreement(archived, lease, today), /Restore/);
        validateAgreement(archived, data.agreements[0], today);
        validateAgreement(setArchived(archived, table, id, false, today), lease, today);
      }
    }
    assert.throws(() => setArchived(db, table, id, true, today), /End current/);
  }
  assert.equal(canDelete({ ...db, bills: [{ property: "other", cancelled: today }] }, "properties", "other"), false);
  const warnings = archiveWarnings(db, { charges: [{ agreement: "a", left: 5000 }], held: { a: 3000 }, credits: { a: 200 } }, "properties", "p");
  assert.equal(warnings.length, 3);
});

test("cancelled bookings retain corrections and release availability, rent and reminders", () => {
  assert.throws(() => cancelAgreement(db, "a", " ", today), /reason/);
  assert.throws(() => cancelAgreement(db, "a", "error", tomorrow), /upcoming/);
  const bill = { id: "b", shares: [{ agreement: "a" }] };
  const entry = { id: "e", agreement: "a", date: today, kind: "Received", amount: 200 };
  for (const change of [{ bills: [bill] }, { entries: [entry] }])
    assert.throws(() => cancelAgreement({ ...db, ...change }, "a", "error", today), /Void/);
  const data = { ...db, bills: [{ ...bill, cancelled: today }], entries: [{ ...entry, voided: "error" }] };
  data.agreements = [cancelAgreement(data, "a", " Duplicate ", today)];
  assert.equal(data.agreements[0].cancelReason, "Duplicate");
  assert.equal(ledger(data, tomorrow).charges.length, 0);
  assert.equal(roomStatuses(data, today)[0].status, "Vacant");
  assert.equal(roomOptions(data, "p", tomorrow, "")[0][2], false);
  assert.equal(tenantDirectory(data, ledger(data, tomorrow), today)[0].status, "No agreement");
  assert.equal(canDelete(data, "tenants", "t"), false);
  assert.ok(setArchived(data, "rooms", "r", true, today).rooms[0].archived);
});

test("database protects history, owner-only recovery, cancellation and archive rules", async () => {
  const pg = new PGlite();
  const owner = "11111111-1111-1111-1111-111111111111", manager = "22222222-2222-2222-2222-222222222222";
  try {
    await pg.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth; grant usage on schema auth to authenticated;
      create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz);
      create function auth.uid() returns uuid language sql stable as $$select current_setting('app.uid',true)::uuid$$;
      insert into auth.users(id) values ('${owner}'), ('${manager}');`);
    for (const file of ["001_portfolios", "002_shared_access", "005_currency", "007_record_lifecycle"])
      await pg.exec(await readFile("supabase/migrations/" + file + ".sql", "utf8"));
    await pg.query("insert into portfolios(owner,data) values ($1,$2)", [owner, JSON.stringify(db)]);
    await pg.query("insert into portfolio_managers(owner,manager,email) values ($1,$2,'manager@example.org')", [owner, manager]);
    const save = data => pg.query("update portfolios set data=$1, revision=revision+1 returning data", [JSON.stringify(data)]);
    const next = recycle(db, "properties", "other");
    await pg.exec(`set role authenticated; set app.uid='${manager}'`);
    await assert.rejects(save(next), /owners/);
    await assert.rejects(save(empty()), /owners/);
    assert.equal((await save({ ...db, tenants: db.tenants.map(t => ({ ...t, name: "Pat" })) })).affectedRows, 1);
    await pg.exec(`set app.uid='${owner}'`);
    await assert.rejects(save(empty()), /owners/);
    await assert.rejects(save({ ...db, agreements: [] }), /owners/);
    const withPayments = { ...db, entries: [{ id: "payment", agreement: "a", kind: "Received", amount: 200 }] };
    await pg.exec("begin");
    await save(withPayments);
    await assert.rejects(save({ ...withPayments, agreements: [cancelAgreement(db, "a", "error", today)] }), /cancellation/);
    await pg.exec("rollback");
    await pg.exec("begin");
    await save(withPayments);
    await assert.rejects(save(db), /owners/);
    await pg.exec("rollback");
    await assert.rejects(save({ ...db, agreements: [{ ...lease, tenant: "free" }] }), /links/);
    await assert.rejects(save({ ...db, rooms: [{ ...db.rooms[0], archived: true }, db.rooms[1]] }), /Restore/);
    await save(next);
    await assert.rejects(save({ ...next, trash: [] }), /restoration/);
    await pg.exec(`set app.uid='${manager}'`);
    await assert.rejects(save(db), /restoration/);
    await pg.exec(`set app.uid='${owner}'`);
    await save(recover(next, "other"));
    const cancelled = { ...db, agreements: [cancelAgreement(db, "a", "error", today)] };
    await save(cancelled);
    await assert.rejects(save(db), /reversed/);
    const archived = setArchived(cancelled, "tenants", "t", true, today);
    await save(archived);
    const replacement = { ...lease, id: "replacement" };
    await assert.rejects(save({ ...archived, agreements: [...archived.agreements, replacement] }), /Restore/);
    const changed = logChange({ ...cancelled, agreements: [...cancelled.agreements, replacement] }, "tenants", "t", "Restored", owner);
    await save(changed);
    await assert.rejects(save({ ...changed, activity: [] }), /history/);
    await assert.rejects(pg.query("select purge_recycle_bin()"), /permission denied/);
    await save(recycle(changed, "rooms", "s"));
    await pg.exec("reset role; alter table portfolios disable trigger guard_portfolio_records");
    await pg.exec("update portfolios set data=jsonb_set(data,'{trash,0,deletedAt}','1'); alter table portfolios enable trigger guard_portfolio_records; set role service_role");
    assert.equal((await pg.query("select purge_recycle_bin() as n")).rows[0].n, 1);
    assert.equal((await pg.query("select purge_recycle_bin() as n")).rows[0].n, 0);
  } finally { await pg.close(); }
});

test("scheduled expiry requires cron authorization", async () => {
  const env = { CRON_SECRET: "cron", NEXT_PUBLIC_SUPABASE_URL: "https://db.example.org", SUPABASE_SECRET_KEY: "secret" };
  const url = "https://example.org/api/cron/recycle-bin";
  assert.equal((await purge(new Request(url), env)).status, 401);
  const res = await purge(new Request(url, { headers: { authorization: "Bearer cron" } }), env, async (url, opts) => {
    assert.match(String(url), /rpc\/purge_recycle_bin/);
    assert.equal(opts.method, "POST");
    return Response.json(2);
  });
  assert.deepEqual(await res.json(), { portfolios: 2 });
});
