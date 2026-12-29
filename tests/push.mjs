import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { generateVAPIDKeys, generateRequestDetails } from "web-push";
import { add, empty } from "../app/ledger.mjs";
import { defaults, reminderLocation } from "../app/notifications.mjs";
import { digest } from "../app/api/push/digest.mjs";
import { manage, scheduledPush, subscriptionFor } from "../app/api/push/service.mjs";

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
  assert.match(notification.body, /Chris/);
  assert.equal(badge, 1);
  handlers.notificationclick({ notification: { ...notification, close() {} }, waitUntil });
  await pending;
  assert.equal(opened, "https://rent.example.org/?reminder=overdue");
  handlers.push({ data: { json: () => ({ ...alert, badge: 0 }) }, waitUntil });
  await pending;
  assert.equal(badge, 0);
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
  let verified = false;
  const http = async (url, init) => {
    const u = new URL(url);
    if (u.pathname === "/auth/v1/user") return Response.json({ id: "owner", email_confirmed_at: verified ? start : null });
    assert.equal(u.pathname, "/rest/v1/push_devices");
    if (init.method === "POST") {
      const row = JSON.parse(init.body);
      assert.equal(row.owner, "owner");
      assert.ok(!devices.has(row.id));
      devices.set(row.id, row);
      return new Response(null, { status: 201 });
    }
    assert.equal(u.searchParams.get("owner"), "eq.owner");
    if (init.method === "HEAD") return new Response(null, { headers: { "content-range": "*/" + devices.size } });
    const id = u.searchParams.get("id").slice(3);
    const row = devices.get(id);
    if (init.method === "DELETE") {
      devices.delete(id);
      return new Response(null, { status: 204 });
    }
    return Response.json(row ? [row] : []);
  };
  let count = 0;
  const send = async (subscription, payload, options) => {
    assert.deepEqual(subscription, sub);
    assert.equal(JSON.parse(payload).target, "test");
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
  assert.equal((await call("remove")).status, 204);
  assert.equal(devices.size, 0);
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
  const send = async () => {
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
