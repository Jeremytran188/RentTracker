import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { generateVAPIDKeys, generateRequestDetails } from "web-push";
import { add, empty } from "../app/ledger.mjs";
import { defaultsFor, reminderLocation } from "../app/notifications.mjs";
import { digest } from "../app/api/push/digest.mjs";
import { manage, scheduledPush, subscriptionFor } from "../app/api/push/service.mjs";

const defaults = defaultsFor(false);
const today = "2026-06-01";
const start = "2026-05-01";
function rental(due = today) {
  return {
    ...empty(), properties: [{ id: "p", currency: "USD" }], rooms: [{ id: "room", property: "p" }],
    tenants: [{ id: "t", name: "Chris" }],
    agreements: [{ id: "a", tenant: "t", room: "room", start, end: "",
      terms: [{ start, due, amount: 90000, frequency: "Quarterly" }] }],
  };
}
const message = (data, options = defaults) => digest({ today, scheduled: true, data, options });
const payment = { id: "receipt", kind: "Rent", date: start, amount: 40000, agreement: "a" };

test("a cancelled booking sends no rent, move, deposit or end-date alerts", async () => {
  const db = rental();
  const options = { ...defaults, monthly: false, weekly: false, moveIn: true, moveOut: true, ending: true, deposit: true };
  for (const days of [0, 1, 7]) {
    Object.assign(db.agreements[0], { start: add(today, days), end: add(today, days), deposit: 15000,
      cancelled: add(today, -1), cancelReason: "Duplicate" });
    assert.equal(await message(db, options), null);
  }
});

test("service worker shows a push, sets and clears the badge, and opens a private local link", async () => {
  const handlers = {};
  let notification, badge, opened, pending;
  const self = {
    location: { origin: "https://rent.example.org" },
    clients: { openWindow(url) { opened = url; } },
    addEventListener(type, handler) { handlers[type] = handler; },
    registration: { showNotification(title, options) { notification = { title, ...options }; } },
  };
  const navigator = { setAppBadge(n) { badge = n; }, clearAppBadge() { badge = 0; } };
  const waitUntil = promise => { pending = promise; };
  runInNewContext(await readFile("public/sw.js", "utf8"), { self, navigator, URL });
  const alert = await message(rental(add(today, -1)), { overdue: true, details: true });
  handlers.push({ data: { json: () => alert }, waitUntil });
  await pending;
  assert.equal(notification.title, "RentTracker");
  assert.equal(notification.renotify, true);
  assert.match(notification.body, /Chris/);
  assert.equal(badge, 1);
  handlers.notificationclick({ notification: { ...notification, close() {} }, waitUntil });
  await pending;
  assert.equal(opened, "https://rent.example.org/?reminder=overdue");
  handlers.push({ data: { json: () => ({ ...alert, badge: 0 }) }, waitUntil });
  await pending;
  assert.equal(badge, 0);
  badge = 4;
  const shared = await digest({ data: rental(add(today, -1)), today, scheduled: true, options: { overdue: true },
    portfolio: "landlord", owner_email: "owner@example.org" });
  handlers.push({ data: { json: () => JSON.parse(JSON.stringify(shared)) }, waitUntil });
  await pending;
  assert.equal(badge, 4); // Another person's overdue rent never changes the app icon.
  handlers.notificationclick({ notification: { ...notification, close() {} }, waitUntil });
  assert.equal(opened, "https://rent.example.org/?reminder=overdue&portfolio=landlord");
});

// Days after the date on which an alert goes out. Negative days are before it.
async function schedule(target, build) {
  const days = [];
  for (let n = -31; n <= 29; n++) {
    const result = await message(build(add(today, -n)), { ...defaults, monthly: false });
    if (result?.body.includes(target)) days.push(n);
  }
  return days;
}

test("bills, requests, invoices and deposits follow up until they are settled", async () => {
  const later = add(today, 400);
  const late = [1, 3, 7, 14, 21, 28];
  const bill = due => ({ ...rental(later), bills: [{ id: "b", property: "p", due, shares: [{ agreement: "a", amount: 100 }] }] });
  assert.deepEqual(await schedule("Unpaid bills", bill), [0, ...late]);
  assert.deepEqual(await schedule("Bills due in 3 days", bill), [-3]);
  const request = (due, status = "New") => ({ ...rental(later), requests: [{ id: "q", status, due }] });
  assert.deepEqual(await schedule("Request deadlines", request), [-3, 0, ...late]);
  assert.deepEqual(await schedule("Request deadlines", due => request(due, "Completed")), []);
  const invoice = (due, fields) => ({ ...rental(later), expenses: [{ id: "e", amount: 500, currency: "USD", due, paid: "", ...fields }] });
  assert.deepEqual(await schedule("Supplier invoices to pay", invoice), [-3, 0, ...late]);
  for (const fields of [{ paid: today }, { voided: "Duplicate" }, { direct: true }])
    assert.deepEqual(await schedule("Supplier invoices to pay", due => invoice(due, fields)), []);

  const deposit = { id: "deposit", kind: "Received", agreement: "a", amount: 50000, date: "2026-01-01", created: 1 };
  const stay = (fields, entries = []) => {
    const db = rental(later);
    Object.assign(db.agreements[0], { deposit: 50000, ...fields });
    return { ...db, entries };
  };
  assert.deepEqual(await schedule("Outstanding deposit", start => stay({ start })), [0, 3, 7, 14, 21, 28]);
  assert.deepEqual(await schedule("Outstanding deposit", start => stay({ start }, [deposit])), []);
  assert.deepEqual(await schedule("Deposits to return", end => stay({ end }, [deposit])), [1, 7, 14]);
  assert.deepEqual(await schedule("Deposits to return", end => stay({ end }, [deposit, { ...deposit, id: "back", kind: "Returned" }])), []);
  assert.equal(reminderLocation("billsSoon", today).filters.window, "Next 7 days");
  assert.deepEqual(reminderLocation("invoices", today), { page: "Expenses", filters: { status: "Unpaid" } });
});

test("each side only hears about the other's changes, and shared alerts stay separate", async () => {
  const db = rental(add(today, 400));
  db.agreements[0].deposit = 50000;
  const entry = (id, kind, fields) => ({ id, kind, date: start, amount: 1000, agreement: "a", created: 1, ...fields });
  db.entries.push(entry("in", "Received", { amount: 5000 }), entry("out", "Returned"), entry("void", "Rent", { voided: true }), entry("rent", "Rent"));
  db.requests = [{ id: "new", status: "New", agreement: "a" }, { id: "done", status: "Completed", agreement: "a" }];
  const pending = ["in", "out", "void", "new", "done"];
  const send = (options, extra) => digest({ data: db, today, options, pending, ...extra });
  const landlord = await send(defaults);
  assert.equal(landlord.body, "Manager payments · 1\nManager refunds, deductions and voids · 2");
  assert.equal(landlord.tag, "changes");
  assert.equal(landlord.title, "RentTracker");
  assert.equal((await send({ outgoing: true })).target, "outgoing");

  const managed = { portfolio: "landlord", owner_email: "owner@example.org" };
  const manager = await send(defaultsFor(true), managed);
  assert.equal(manager.body, "New requests from the landlord · 1");
  assert.equal(manager.title, "RentTracker · Shared portfolio");
  assert.equal(manager.tag, "changes:landlord");
  assert.equal(manager.portfolio, "landlord");
  assert.equal(manager.badge, undefined);
  assert.equal(reminderLocation(manager.target, today).page, "Requests");
  assert.equal((await send({ ...defaultsFor(true), details: true }, managed)).title, "RentTracker · owner@example.org");
  // The income summaries are for the landlord, so they aren't offered to managers.
  assert.deepEqual(Object.keys(defaults).filter(key => !(key in defaultsFor(true))), ["monthly", "weekly", "manager", "outgoing"]);
});

test("local-day cadence, partial balances, grouping, quiet days and privacy", async () => {
  for (const days of [-3, 0, 1, 2, 3, 4, 7, 8, 14, 21]) {
    const result = await message(rental(add(today, -days)), { ...defaults, monthly: false });
    const expected = days < 0 ? "upcoming" : days === 0 ? "today" :
      [1, 3, 7, 14, 21].includes(days) ? "overdue" : undefined;
    assert.equal(result?.target, expected);
  }
  const db = rental();
  db.entries.push(payment);
  const privateAlert = await message(db);
  assert.equal(privateAlert.target, "summary");
  assert.doesNotMatch(privateAlert.body, /Chris|USD|500/);
  assert.match(privateAlert.body, /Monthly income summary · 1 payment/);
  const visible = await message(db, { ...defaults, details: true });
  assert.match(visible.body, /Chris.*USD.*500/);
  assert.match(visible.body, /Monthly income summary.*USD.*400/);
  db.entries.push({ ...payment, id: "second", amount: 60000 });
  assert.equal(await message(db, { today: true }), null);
  db.entries[1].voided = true;
  assert.equal((await message(db, { today: true })).target, "today");
  db.bills.push({ id: "b", property: "p", due: add(today, -3), shares: [{ agreement: "a", amount: 100 }] });
  const grouped = await message(db);
  assert.equal(grouped.badge, 1);
  assert.match(grouped.body, /Unpaid bills/);
  db.bills[0].cancelled = true;
  assert.equal((await message(db)).badge, 0);
  assert.equal(await message(empty()), null);
});

test("move-ins, deposits, agreement dates, localized summaries and payment activity", async () => {
  const db = rental(start);
  const agreement = db.agreements[0];
  agreement.end = add(today, 30);
  assert.equal((await message(db, { ending: true })).target, "ending");
  agreement.end = add(today, 7);
  assert.equal((await message(db, { ending: true })).target, "ending");
  agreement.end = add(today, 1);
  assert.equal((await message(db, { moveOut: true })).target, "moveOut");
  db.entries.push({ ...payment, date: add(today, -2) });
  const summary = await message(db, { weekly: true, details: true });
  assert.match(summary.body, /Weekly portfolio summary.*400/);
  const activity = await digest({ data: db, today, language: "vi", options: { manager: true }, pending: ["receipt"] });
  assert.match(activity.body, /người quản lý/);
  assert.doesNotMatch(activity.body, /Chris|USD/);
  agreement.start = add(today, 1);
  assert.equal((await message(db, { moveIn: true })).target, "moveIn");
  agreement.start = today;
  agreement.deposit = 50000;
  assert.equal((await message(db, { deposit: true })).target, "deposit");
  db.entries.push({ ...payment, id: "deposit", kind: "Received", amount: 50000 });
  assert.equal(await message(db, { deposit: true }), null);
  assert.deepEqual(reminderLocation("monthly", today).filters, { tab: "Income", from: start, to: "2026-05-31" });
  assert.equal(reminderLocation("overdue", today).filters.window, "Overdue");
  assert.equal(reminderLocation("unknown", today), null);
});

const { publicKey, privateKey } = generateVAPIDKeys();
const env = { NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co", SUPABASE_SECRET_KEY: "secret",
  CRON_SECRET: "cron", VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: "mailto:test@example.org" };
const sub = { endpoint: "https://web.push.apple.com/test",
  keys: { p256dh: generateVAPIDKeys().publicKey, auth: randomBytes(16).toString("base64url") } };
const request = (token, body) => new Request("https://rent.example.org", {
  method: "POST", headers: { authorization: "Bearer " + token }, body: JSON.stringify(body),
});

test("verified account owns subscription, endpoint checks, fixed test message and removal", async () => {
  for (const endpoint of ["http://web.push.apple.com/test", "https://web.push.apple.com.example.org/a",
    "https://localhost/path", "https://fcm.googleapis.com:8000/"]) {
    assert.equal(subscriptionFor({ ...sub, endpoint }), null);
  }
  const devices = new Map();
  const landlord = "33333333-3333-3333-3333-333333333333", stranger = "44444444-4444-4444-4444-444444444444";
  let verified = false;
  const http = async (url, init) => {
    const u = new URL(url);
    if (u.pathname === "/auth/v1/user") return Response.json({ id: "owner", email_confirmed_at: verified ? start : null });
    assert.equal(u.pathname, "/rest/v1/push_devices");
    if (init.method === "POST") {
      const row = JSON.parse(init.body);
      assert.equal(row.owner, "owner");
      assert.ok(!devices.has(row.id));
      if (row.portfolio === stranger) return Response.json({ code: "23503" }, { status: 409 });
      devices.set(row.id, row);
      return new Response(null, { status: 201 });
    }
    assert.equal(u.searchParams.get("owner"), "eq.owner");
    if (init.method === "HEAD") return new Response(null, { headers: { "content-range": "*/" + devices.size } });
    const [, operator, id] = u.searchParams.get("id").match(/^(eq|like)\.(.+?)%?$/);
    if (operator === "like") {
      const matching = [...devices.keys()].filter(key => key.startsWith(id));
      if (init.method === "DELETE") matching.forEach(key => devices.delete(key));
      return init.method === "DELETE" ? new Response(null, { status: 204 }) : Response.json(matching.map(id => ({ id })));
    }
    const row = devices.get(id);
    if (init.method === "DELETE") {
      devices.delete(id);
      return new Response(null, { status: 204 });
    }
    if (init.method === "PATCH") Object.assign(row, JSON.parse(init.body));
    return Response.json(row ? [row] : []);
  };
  let count = 0;
  const send = async (subscription, payload, options) => {
    assert.deepEqual(subscription, sub);
    assert.equal(JSON.parse(payload).target, "test");
    assert.equal(options.TTL, 60);
    // Exercise the actual sender's serialization and VAPID signing without network access.
    const details = generateRequestDetails(subscription, payload, options);
    assert.equal(details.endpoint, sub.endpoint);
    assert.ok(details.body.length);
    count++;
  };
  const call = (action, settings) => manage(request("token", { action, subscription: sub,
    owner: "other", hour: 9, timeZone: "Asia/Ho_Chi_Minh", options: defaults, ...settings }), env, http, send);
  assert.equal((await call("save")).status, 403);
  verified = true;
  assert.equal((await call("save", { hour: 24 })).status, 400);
  assert.equal((await call("save")).status, 204);
  const pc = { subscription: { ...sub, endpoint: "https://fcm.googleapis.com/fcm/send/desktop" }, hour: 14 };
  assert.equal((await call("save", pc)).status, 204);
  assert.equal(devices.size, 2);
  assert.equal((await (await call("read", pc)).json()).hour, 14);
  assert.equal((await call("remove", pc)).status, 204);
  assert.equal(devices.size, 1);
  assert.equal((await (await call("read")).json()).hour, 9);
  assert.equal((await call("test")).status, 204);
  assert.equal(count, 1);

  // A page from before an update sends fewer topics. The ones it doesn't know keep their values.
  const { outgoing, invoices, ...older } = defaults;
  assert.equal((await call("save", { options: { ...older, invoices: false } })).status, 204);
  assert.equal((await call("save", { options: { ...older, bills: false } })).status, 204);
  const { options } = await (await call("read")).json();
  assert.deepEqual([options.outgoing, options.invoices, options.bills], [true, false, false]);
  assert.equal((await call("save", { options: { ...defaults, bills: "yes" } })).status, 400);

  // The same browser can also follow a portfolio it manages, with settings of its own.
  const shared = { portfolio: landlord, options: { ...defaultsFor(true), monthly: true } };
  assert.deepEqual(await (await call("read", shared)).json(), { following: true });
  assert.equal((await call("save", { ...shared, portfolio: "landlord" })).status, 400);
  assert.equal((await call("save", { ...shared, portfolio: [landlord] })).status, 400);
  assert.equal((await call("save", { ...shared, portfolio: stranger })).status, 403);
  assert.equal((await call("save", shared)).status, 204);
  assert.deepEqual([...devices.values()].map(row => row.portfolio), [undefined, landlord]);
  assert.equal([...devices.values()][1].options.monthly, undefined);
  assert.deepEqual(await (await call("remove", shared)).json(), { following: true });
  assert.equal(devices.size, 1);
  assert.equal((await call("save", shared)).status, 204);
  assert.equal((await call("remove")).status, 204); // Signing out clears every portfolio.
  assert.equal(devices.size, 0);
  assert.equal(await (await call("read")).json(), null);
});

test("cron requires auth, claims once, releases failed claims and deletes expired subscriptions", async () => {
  const original = { id: "device", data: rental(), version: "first", today, last_sent: null, scheduled: true,
    subscription: sub, pending: [], options: defaults };
  let row = { ...original }, sent = 0, failure = 503;
  const http = async (url, init) => {
    const u = new URL(url);
    if (u.pathname.endsWith("push_recipients")) return Response.json([original]);
    if (u.searchParams.get("version") !== "eq." + row.version) return Response.json([]);
    if (init.method === "DELETE") {
      row = null;
      return new Response(null, { status: 204 });
    }
    row = { ...row, ...JSON.parse(init.body) };
    return Response.json([{ id: row.id }]);
  };
  const send = async (subscription, payload, options) => {
    assert.equal(options.TTL, 12 * 3600);
    if (failure) throw Object.assign(Error(), { statusCode: failure });
    sent++;
  };
  const run = () => scheduledPush(request("cron"), env, http, send);
  assert.equal((await scheduledPush(request("incorrect"), env, http, send)).status, 401);
  assert.equal((await run()).status, 502);
  assert.equal(row.last_sent, null);
  original.version = row.version;
  failure = null;
  await Promise.all([run(), run()]);
  assert.equal(sent, 1);
  assert.equal(row.last_sent, today);
  row = { ...original };
  failure = 410;
  assert.equal((await run()).status, 200);
  assert.equal(row, null);
});
