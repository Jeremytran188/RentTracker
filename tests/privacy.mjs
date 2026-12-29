import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import test from "node:test";
import assert from "node:assert/strict";
import { empty } from "../app/ledger.mjs";
test("Postgres policies isolate two owners and validate links", async () => {
  const pg = new PGlite();
  try {
    const a = "11111111-1111-1111-1111-111111111111",
      b = "22222222-2222-2222-2222-222222222222";
    await pg.exec(`create role anon; create role authenticated;create schema auth;
 grant usage on schema auth to authenticated;
 create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz);
 insert into auth.users values ('${a}','owner@example.org',now()),('${b}','Manager@example.org',null);
 create function auth.uid() returns uuid language sql stable as $$select current_setting('app.uid')::uuid$$;`);
    await pg.exec(
      await readFile("supabase/migrations/001_portfolios.sql", "utf8"),
    );
    await pg.exec(await readFile("supabase/migrations/002_shared_access.sql", "utf8"));
    await pg.exec("create role service_role bypassrls; alter table auth.users add raw_user_meta_data jsonb");
    await pg.exec(await readFile("supabase/migrations/003_email_reminders.sql", "utf8"));
    await pg.exec(await readFile("supabase/migrations/004_invitation_mail.sql", "utf8"));
    await pg.exec(await readFile("supabase/migrations/005_currency.sql", "utf8"));
    await pg.exec(await readFile("supabase/migrations/006_web_push.sql", "utf8"));
    await pg.exec(await readFile("supabase/migrations/007_record_lifecycle.sql", "utf8"));
    await pg.exec(await readFile("supabase/migrations/008_requests.sql", "utf8"));
    await pg.exec(await readFile("supabase/migrations/009_expense_records.sql", "utf8"));
    const recipients = async () => (await pg.query("select * from reminder_recipients()")).rows;
    const subscribe = owner => pg.query(
      "insert into email_reminders(owner,enabled,time_zone,language) values ($1,true,'Asia/Ho_Chi_Minh','vi')",
      [owner],
    );
    await pg.exec(`set role authenticated;set app.uid='${a}'`);
    const insert = (data) =>
      pg.query("insert into portfolios(data) values($1)", [
        JSON.stringify(data),
      ]);
    const initial = {
      ...empty(),
      properties: [{ id: "house" }, { id: "second" }],
      rooms: [
        { id: "r", property: "house" },
        { id: "r2", property: "second" },
      ],
    };
    await insert(initial);
    await pg.exec(`set app.uid='${b}'`);
    assert.equal(
      (await pg.query("select * from portfolios where owner=$1", [a])).rows
        .length,
      0,
    );
    assert.equal(
      (
        await pg.query(
          "update portfolios set revision=3 where owner=$1 returning *",
          [a],
        )
      ).rows.length,
      0,
    );
    await assert.rejects(
      insert({ ...empty(), rooms: [{ id: "r", property: "house" }] }),
      /check constraint/,
    );
    await assert.rejects(
      pg.query("insert into portfolios(owner,data) values ($1,$2)", [
        a,
        JSON.stringify(empty()),
      ]),
      /row-level security/,
    );
    await insert(empty());
    await assert.rejects(subscribe(a), /row-level security/);
    await subscribe(b);
    await assert.rejects(recipients(), /permission denied/);
    await pg.exec("set role service_role");
    assert.deepEqual(await recipients(), []); // Manager's address is unverified.
    await pg.exec("set role authenticated; update email_reminders set enabled=false");
    assert.equal(
      (await pg.query("select owner from portfolios")).rows[0].owner,
      b,
    );
    const list = async () => (await pg.query("select * from shared_portfolios()")).rows;
    const edit = async () => (await pg.query(
      "update portfolios set data=$1, revision=revision+1 where owner=$2 and revision=1 returning owner",
      [JSON.stringify({ ...initial, tenants: [{ id: "new" }] }), a],
    )).rows;
    await pg.exec(`set app.uid='${a}'`);
    await subscribe(a);
    await assert.rejects(pg.query("update email_reminders set last_sent_on=current_date"), /permission denied/);
    const { id } = (await pg.query(
      "insert into portfolio_managers(email) values ('manager@example.org') returning id",
    )).rows[0];
    const claim = async owner => (await pg.query("select claim_invitation_mail($1,$2) as email", [owner, id])).rows[0].email;
    await assert.rejects(claim(a), /permission denied/);
    await pg.exec("set role service_role");
    assert.equal(await claim(b), null);
    assert.equal(await claim(a), "manager@example.org");
    assert.equal(await claim(a), null);
    await pg.exec("set role authenticated");
    const accept = () => pg.query("select accept_portfolio($1)", [id]);
    await assert.rejects(accept(), /unavailable/);
    await pg.exec(`set app.uid='${b}'`);
    assert.deepEqual(await list(), []);
    await assert.rejects(accept(), /unavailable/);
    await pg.exec(`reset role; update auth.users set email_confirmed_at=now() where id='${b}'; set role authenticated`);
    assert.deepEqual(await list(), [{ id, owner: a, owner_email: "owner@example.org", accepted: false }]);
    assert.deepEqual(await edit(), []);
    assert.equal((await pg.query("select * from portfolios")).rows.length, 1);
    await accept();
    assert.equal((await list())[0].accepted, true);
    await assert.rejects(pg.query("update portfolios set data=$1 where owner=$2", [JSON.stringify(empty()), a]), /owners/);
    const due = async (hour, manager = null) => (await pg.query(
      "select * from push_recipients('', $1, $2)", [manager, "2026-05-01T" + hour + ":00:00Z"],
    )).rows;
    await assert.rejects(due("02"), /permission denied/);
    await assert.rejects(pg.query("select * from push_devices"), /permission denied/);
    await pg.exec("begin; set role service_role");
    await pg.query(`insert into push_devices(id, owner, subscription, options, time_zone, send_hour, language)
      values ('test', $1, '{}', '{"manager":true}', 'Asia/Ho_Chi_Minh', 9, 'vi')`, [a]);
    assert.deepEqual(await due("01"), []);
    const device = (await due("02"))[0];
    assert.ok(device.scheduled);
    await pg.exec("update push_devices set last_sent = '2026-05-01'; set role authenticated");
    // Actor is the accepted manager. A manager edit may queue a payment but never read a device.
    await pg.query("update portfolios set data=$1 where owner=$2", [JSON.stringify({
      ...initial,
      tenants: [{ id: "t" }], agreements: [{ id: "lease", start: "2026-01-01", room: "r", tenant: "t" }],
      entries: [{ id: "rent", agreement: "lease", kind: "Rent" }],
    }), a]);
    await pg.exec("set role service_role");
    assert.deepEqual(await due("02", a), []);
    const activity = (await due("02", b))[0];
    assert.deepEqual(activity.pending, ["rent"]);
    assert.equal(activity.scheduled, false);
    assert.notEqual(activity.version, device.version);
    await pg.exec("update push_devices set pending = '{}'");
    assert.deepEqual(await due("02"), []);
    await pg.exec("rollback");
    assert.equal((await pg.query("select * from portfolios")).rows.length, 2);
    assert.deepEqual((await pg.query("select owner from email_reminders")).rows, [{ owner: b }]);
    assert.equal((await pg.query("update email_reminders set enabled=false where owner=$1", [a])).affectedRows, 0);
    await pg.exec("set role service_role");
    const rows = await recipients();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].email, "owner@example.org");
    assert.equal(rows[0].data.properties[0].id, "house");
    assert.equal(rows[0].language, "vi");
    await pg.query("update email_reminders set last_sent_on='2026-06-01' where owner=$1", [a]);
    assert.equal((await recipients())[0].last_sent_on.toISOString().slice(0, 10), "2026-06-01");
    assert.deepEqual((await pg.query("select * from reminder_recipients($1)", [a])).rows, []);
    await pg.exec("reset role");
    const audit = await readFile("supabase/check-access.sql", "utf8");
    await pg.exec(audit);
    const restored = new PGlite({ loadDataDir: await pg.dumpDataDir() });
    try {
      await restored.exec(audit);
      for (const table of ["auth.users", "portfolios", "portfolio_managers", "email_reminders"]) {
        const sql = `select * from ${table} order by 1`;
        assert.deepEqual((await restored.query(sql)).rows, (await pg.query(sql)).rows);
      }
      await restored.exec(`set role authenticated; set app.uid='${b}'`);
      assert.equal((await restored.query("select * from portfolios")).rows.length, 2);
      await restored.exec("delete from portfolio_managers");
      assert.deepEqual((await restored.query("select owner from portfolios")).rows, [{ owner: b }]);
      await restored.exec("reset role; alter table portfolios disable row level security");
      await assert.rejects(restored.exec(audit), /Check RLS/);
    } finally {
      await restored.close();
    }
    await pg.exec("set role authenticated");
    assert.deepEqual(await edit(), [{ owner: a }]);
    assert.deepEqual(await edit(), []); // stale revision
    await assert.rejects(pg.query("insert into portfolio_managers(owner,email) values ($1,'other@example.org')", [a]), /permission denied/);
    await assert.rejects(pg.query("update portfolio_managers set manager=$1", [a]), /permission denied/);
    await pg.exec(`set app.uid='${a}'; delete from portfolio_managers; set app.uid='${b}'`);
    assert.deepEqual(await list(), []);
    await assert.rejects(accept(), /unavailable/);
    assert.equal((await pg.query("select * from portfolios")).rows.length, 1);
    assert.equal((await pg.query("update portfolios set revision=3 where owner=$1 returning owner", [a])).rows.length, 0);
    await assert.rejects(pg.exec("insert into exchange_rates(date, quote, rate) values ('2026-01-01','VND',25000)"), /permission denied/);
    const doc = {
      ...empty(), properties: [{ id: "p", currency: "VND" }],
      rooms: [{ id: "room", property: "p" }], tenants: [{ id: "tenant" }],
      agreements: [{ id: "rent", tenant: "tenant", room: "room", currency: "VND", start: "2026-01-01" }],
      entries: [{ id: "receipt", agreement: "rent", currency: "VND", fx: { currency: "USD", actual: 300 } }],
    };
    const updateDoc = () => pg.query("update portfolios set data=$1 where owner=$2", [JSON.stringify(doc), b]);
    assert.equal((await updateDoc()).affectedRows, 1);
    delete doc.entries[0].currency;
    await assert.rejects(updateDoc(), /Entry currency mismatch/);
    doc.properties[0].currency = "USD";
    await assert.rejects(updateDoc(), /Property currency is locked/);
    await pg.exec("set role service_role");
    await pg.exec("insert into exchange_rates(date, quote, rate) values ('2026-01-01','VND',25000) on conflict do nothing");
    await assert.rejects(pg.exec("update exchange_rates set rate=1"), /permission denied/);
    await pg.exec("set role anon");
    await assert.rejects(pg.exec("select * from exchange_rates"), /permission denied/);
    await assert.rejects(recipients(), /permission denied/);
    await assert.rejects(pg.query("select * from email_reminders"), /permission denied/);
    await assert.rejects(list(), /permission denied/);
    await assert.rejects(
      pg.query("select * from portfolios"),
      /permission denied/,
    );
  } finally {
    await pg.close();
  }
});
