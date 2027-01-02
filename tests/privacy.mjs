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
    await pg.exec(await readFile("supabase/migrations/010_manager_push.sql", "utf8"));
    await pg.exec(await readFile("supabase/migrations/011_remove_tenant_links.sql", "utf8"));
    await pg.exec(await readFile("supabase/migrations/012_resend_invitation.sql", "utf8"));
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
    // A failed email can be sent again, up to three attempts for an invitation and ten an hour for its sender.
    for (let i = 0; i < 3; i++) assert.equal(await claim(a), "manager@example.org");
    assert.equal(await claim(a), null);
    await pg.exec("reset role; begin; update invitation_mail set invitation = gen_random_uuid()");
    for (let i = 0; i < 3; i++) assert.equal(await claim(a), "manager@example.org");
    await pg.exec("update invitation_mail set invitation = gen_random_uuid()");
    await pg.query("insert into invitation_mail(invitation, sender) select gen_random_uuid(), $1 from generate_series(1, 4)", [a]);
    assert.equal(await claim(a), null);
    await pg.exec("update invitation_mail set claimed_at = now() - interval '2 hours'");
    assert.equal(await claim(a), "manager@example.org");
    await pg.exec("rollback");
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
      // The audit also fails while the tenant link function is still there.
      await restored.exec("reset role; create function tenant_requests(uuid, text, jsonb) returns jsonb language sql as 'select null::jsonb'");
      await assert.rejects(restored.exec(audit), /migration 011/);
      await restored.exec("alter table portfolios disable row level security");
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

test("push queues each side's changes for the other and ends with a manager's access", async () => {
  const pg = new PGlite();
  const owner = "11111111-1111-1111-1111-111111111111", manager = "22222222-2222-2222-2222-222222222222",
    stranger = "33333333-3333-3333-3333-333333333333";
  try {
    await pg.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; grant usage on schema auth to authenticated;
      create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('app.uid', true), '')::uuid$$;
      insert into auth.users(id, email, email_confirmed_at) values ('${owner}','owner@example.org',now()),
        ('${manager}','manager@example.org',now()), ('${stranger}','other@example.org',now());`);
    const migrate = name => readFile("supabase/migrations/" + name + ".sql", "utf8").then(sql => pg.exec(sql));
    for (const name of ["001_portfolios", "002_shared_access", "005_currency", "006_web_push", "007_record_lifecycle", "008_requests", "009_expense_records"])
      await migrate(name);
    let db = { ...empty(), properties: [{ id: "p", currency: "USD" }], rooms: [{ id: "r", property: "p" }], tenants: [{ id: "t" }],
      agreements: [{ id: "a", room: "r", tenant: "t", start: "2026-01-01", currency: "USD" }], requests: [], expenses: [],
      entries: [{ id: "old", agreement: "a", kind: "Rent", currency: "USD" }] };
    await pg.query("insert into portfolios(owner, data) values ($1, $2)", [owner, JSON.stringify(db)]);
    await pg.query("insert into portfolio_managers(owner, manager, email) values ($1, $2, 'manager@example.org')", [owner, manager]);
    const device = (id, user, options, portfolio) => pg.query(`insert into push_devices(id, owner, subscription, options, time_zone, send_hour, language${portfolio ? ", portfolio" : ""})
      values ($1, $2, '{}', $3, 'UTC', 9, 'en'${portfolio ? ", $4" : ""})`, [id, user, JSON.stringify(options), ...(portfolio ? [portfolio] : [])]);
    // Devices set up before this migration keep working and stay on the person's own portfolio.
    await device("landlord", owner, { manager: true });
    await migrate("010_manager_push");
    await device("both", owner, { manager: true, outgoing: true });
    await device("manager", manager, { newRequests: true }, owner);
    await device("muted", manager, { newRequests: false }, owner);
    await assert.rejects(device("stranger", stranger, { newRequests: true }, owner), /push_devices_access/);
    await assert.rejects(device("self", owner, { newRequests: true }, owner), /check constraint/);

    const recipients = async (actor, time = "2026-05-01T01:00:00Z") =>
      (await pg.query("select * from push_recipients('', $1, $2)", [actor, time])).rows;
    // Saves as one person through the same policies as the app, then returns and clears what was queued.
    async function save(actor, changes) {
      db = { ...db, ...changes };
      await pg.exec(`set app.uid = '${actor}'; set role authenticated`);
      assert.equal((await pg.query("update portfolios set data = $1 where owner = $2", [JSON.stringify(db), owner])).affectedRows, 1);
      await pg.exec("reset role");
      const rows = await recipients(actor);
      assert.deepEqual(await recipients(actor === owner ? manager : owner), []);
      await pg.exec("update push_devices set pending = '{}', actor = null");
      return Object.fromEntries(rows.map(row => [row.id, row.pending]));
    }
    const entry = (id, kind) => ({ id, kind, agreement: "a", currency: "USD" });
    const request = (id, status) => ({ id, status, title: "Tap", property: "p", room: "", tenant: "", agreement: "", currency: "USD", timeline: [] });

    assert.deepEqual(await save(manager, { entries: [...db.entries, entry("rent", "Rent"), entry("back", "Returned")] }),
      { both: ["rent", "back"], landlord: ["rent"] });
    assert.deepEqual(await save(manager, { entries: db.entries.map(e => e.id === "old" ? { ...e, voided: "Duplicate" } : e) }), { both: ["old"] });
    // Neither an old void, an edit, nor the manager's own request is reported again.
    assert.deepEqual(await save(manager, { entries: db.entries.map(e => ({ ...e, note: "x" })), requests: [request("theirs", "New")] }), {});
    assert.deepEqual(await save(owner, { entries: [...db.entries, entry("mine", "Rent")] }), {});
    assert.deepEqual(await save(owner, { requests: [...db.requests, request("tap", "New"), request("done", "Completed")] }), { manager: ["tap"] });
    assert.deepEqual(await save(owner, { requests: db.requests.map(r => ({ ...r, status: "Completed" })) }), {});

    const due = await recipients(null, "2026-05-01T09:00:00Z");
    assert.deepEqual(due.map(row => [row.id, row.portfolio, row.owner_email, row.data.properties.length]), [
      ["both", null, null, 1], ["landlord", null, null, 1], ["manager", owner, "owner@example.org", 1], ["muted", owner, "owner@example.org", 1]]);
    await pg.exec(`set app.uid = '${owner}'; set role authenticated`);
    await assert.rejects(pg.query("select * from push_devices"), /permission denied/);
    await assert.rejects(recipients(null), /permission denied/);
    // Revoking access removes the manager's devices straight away.
    await pg.exec("delete from portfolio_managers; reset role");
    assert.deepEqual((await pg.query("select id from push_devices order by id")).rows.map(row => row.id), ["both", "landlord"]);
  } finally { await pg.close(); }
});
