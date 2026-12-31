import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { generateVAPIDKeys } from "web-push";
import { empty, add } from "../../app/ledger.mjs";

// Local Supabase-configured build. No real push subscriptions, auth or writes.
const url = process.env.RENTTRACKER_TEST_URL || "http://127.0.0.1:3000";
const browser = await chromium.launch(process.env.BRAVE_PATH
  ? { executablePath: process.env.BRAVE_PATH } : { channel: "msedge" });
const { publicKey } = generateVAPIDKeys();
const user = { id: "personal", email: "owner@example.org", email_confirmed_at: "2026-01-01" };
const date = add(new Date().toLocaleDateString("sv-SE"), -1);
const portfolio = {
  ...empty(), properties: [{ id: "p", name: "Home" }], rooms: [{ id: "r", property: "p", name: "101" }],
  tenants: [{ id: "t", name: "Sample" }],
  agreements: [{ id: "a", tenant: "t", room: "r", start: date, arrangements: {},
    terms: [{ start: date, due: date, amount: 50000, frequency: "Monthly" }] }],
};
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  let prefs = null, tests = 0;
  await page.route("**/*", async route => {
    const request = route.request();
    const target = new URL(request.url());
    const reply = json => route.fulfill({ json });
    if (target.pathname === "/api/push") {
      if (request.method() === "GET") return reply({ publicKey });
      assert.equal(request.headers().authorization, "Bearer mock");
      const body = request.postDataJSON();
      if (body.action === "read") return reply(prefs);
      if (body.action === "save") prefs = body;
      if (body.action === "test") tests++;
      if (body.action === "remove") prefs = null;
      return route.fulfill({ status: 204 });
    }
    if (target.origin === new URL(url).origin) return route.continue();
    if (target.pathname === "/auth/v1/token")
      return reply({ user, access_token: "mock", refresh_token: "mock", expires_in: 3600, token_type: "bearer" });
    if (target.pathname === "/auth/v1/user") return reply(user);
    if (target.pathname === "/rest/v1/portfolios") return reply([{ owner: user.id, revision: 1, data: portfolio }]);
    if (target.pathname.startsWith("/rest/v1/")) return reply([]);
    return route.abort();
  });
  await page.addInitScript(() => {
    const sub = { endpoint: "https://web.push.apple.com/test", unsubscribe: async () => localStorage.removeItem("mockPush") };
    PushManager.prototype.getSubscription = async () => localStorage.mockPush ? sub : null;
    PushManager.prototype.subscribe = async options => {
      if (!navigator.userActivation.isActive || options.applicationServerKey.length !== 65) throw Error("Invalid subscription");
      localStorage.mockPush = "1";
      return sub;
    };
    Object.defineProperty(window, "Notification", { value: { permission: "default" } });
    navigator.setAppBadge = async value => window.badge = value;
    navigator.clearAppBadge = async () => window.badge = 0;
  });
  const click = name => page.getByRole("button", { name, exact: true }).click();
  await page.goto(url + "/?sign-in");
  assert.equal(await page.evaluate(async () => {
    const manifest = document.querySelector("link[rel=manifest]");
    return (await (await fetch(manifest.href)).json()).display;
  }), "standalone");
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill("test-only");
  await click("Sign in");
  await click("Turn on reminders");
  assert.ok(await page.evaluate(async () => (await navigator.serviceWorker.ready).active.scriptURL.endsWith("/sw.js")));
  await page.waitForFunction(() => window.badge === 1);
  assert.equal(prefs.hour, 9);
  assert.equal(prefs.options.details, false);
  await click("Menu");
  await click("Settings");
  const { width, height } = await page.getByRole("switch", { name: "Overdue rent" }).boundingBox();
  assert.deepEqual([width, height], [40, 24]);
  await page.getByRole("switch", { name: "Overdue rent" }).click();
  await page.getByRole("combobox", { name: /Reminder time/ }).selectOption("11");
  await click("Send test notification");
  await page.getByText("Test notification sent.").waitFor();
  assert.equal(tests, 1);
  assert.equal(prefs.hour, 11);
  assert.equal(prefs.options.overdue, false);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.goto(url + "/?reminder=overdue");
  await page.getByRole("heading", { name: "Payments", exact: true }).waitFor();
  await page.locator('button[aria-pressed="true"]').filter({ hasText: "Overdue" }).waitFor();
  await click("Menu");
  await click("Settings");
  await click("Turn off reminders");
  await page.waitForFunction(() => window.badge === 0);
  assert.equal(prefs, null);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(() => {
    if (!navigator.brave) Object.defineProperty(navigator, "brave", { value: { isBrave: async () => true } });
    const subscribe = PushManager.prototype.subscribe;
    PushManager.prototype.subscribe = async () => {
      PushManager.prototype.subscribe = subscribe;
      throw new DOMException("Registration failed - push service error", "AbortError");
    };
  });
  await click("Turn on reminders");
  const help = page.getByRole("alert").filter({ hasText: "brave://settings/privacy" });
  await help.waitFor();
  assert.equal(prefs, null);
  await click("Turn on reminders");
  await page.getByText("Reminders saved.").waitFor();
  await help.waitFor({ state: "detached" });
  await click("Turn off reminders");
  await page.getByRole("button", { name: "Turn on reminders" }).waitFor();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.addInitScript(() => Object.defineProperty(navigator, "userAgent", { value: "iPhone" }));
  await page.reload();
  await page.getByText(/In Safari, tap Share/).waitFor();
  assert.deepEqual(errors, []);
  await page.close();

  // A manager opens an alert for a shared portfolio, then sets each portfolio up separately on the same device.
  const landlord = "33333333-3333-3333-3333-333333333333", manager = { ...user, id: "44444444-4444-4444-4444-444444444444" };
  const access = { id: "access", owner: landlord, owner_email: "landlord@example.org", accepted: true };
  const saved = new Map(), read = [], activity = [];
  const shared = await browser.newPage({ viewport: { width: 375, height: 812 } });
  shared.setDefaultTimeout(6500);
  shared.on("pageerror", e => errors.push(e.message));
  let revision = 1;
  await shared.route("**/*", async route => {
    const request = route.request();
    const target = new URL(request.url());
    const reply = json => route.fulfill({ json });
    if (target.pathname === "/api/push") {
      if (request.method() === "GET") return reply({ publicKey });
      const { action, portfolio: id, ...body } = request.postDataJSON();
      if (action === "activity") activity.push(id);
      if (action === "save") saved.set(id, body);
      if (action === "remove") saved.delete(id);
      if (action === "read") return reply(saved.get(id) || (saved.size ? { following: true } : null));
      return action === "remove" && saved.size ? reply({ following: true }) : route.fulfill({ status: 204 });
    }
    if (target.origin === new URL(url).origin) return route.continue();
    if (target.pathname === "/auth/v1/token")
      return reply({ user: manager, access_token: "mock", refresh_token: "mock", expires_in: 3600, token_type: "bearer" });
    if (target.pathname === "/auth/v1/user") return reply(manager);
    if (target.pathname.endsWith("/rpc/shared_portfolios")) return reply([access]);
    if (target.pathname === "/rest/v1/portfolios") {
      if (request.method() === "PATCH") return reply([{ revision: ++revision }]);
      read.push(target.searchParams.get("owner").slice(3));
      return reply([{ owner: read.at(-1), revision, data: portfolio }]);
    }
    if (target.pathname.startsWith("/rest/v1/")) return reply([]);
    return route.abort();
  });
  await shared.addInitScript(() => {
    const sub = { endpoint: "https://web.push.apple.com/test", unsubscribe: async () => localStorage.removeItem("mockPush") };
    PushManager.prototype.getSubscription = async () => localStorage.mockPush ? sub : null;
    PushManager.prototype.subscribe = async () => { localStorage.mockPush = "1"; return sub; };
    Object.defineProperty(window, "Notification", { value: { permission: "default" } });
    navigator.setAppBadge = async value => window.badge = value;
    navigator.clearAppBadge = async () => window.badge = 0;
  });
  const press = name => shared.getByRole("button", { name, exact: true }).click();
  const toggle = name => shared.getByRole("switch", { name });
  async function settings() {
    await press("Menu");
    await press("Settings");
  }
  await shared.goto(url + "/?reminder=overdue&portfolio=" + landlord);
  await shared.getByLabel("Email").fill(manager.email);
  await shared.getByLabel("Password", { exact: true }).fill("test-only");
  await press("Sign in");
  await shared.getByText("Managing landlord@example.org’s portfolio").waitFor();
  await shared.locator('button[aria-pressed="true"]').filter({ hasText: "Overdue" }).waitFor();
  assert.deepEqual([...new Set(read)], [landlord]); // Their own portfolio never appears first.
  assert.equal(new URL(shared.url()).search, "");
  await settings();
  await press("Turn on reminders");
  assert.equal(await toggle("New requests from the landlord").isChecked(), true);
  for (const name of ["Manager payments", "Monthly income summary"]) assert.equal(await toggle(name).count(), 0);
  assert.ok(await shared.evaluate(() => window.badge === undefined && document.documentElement.scrollWidth <= innerWidth));
  await press("Return to my portfolio");
  await settings();
  await press("Turn on reminders");
  assert.equal(await toggle("Manager payments").isChecked(), true);
  assert.equal(await toggle("Manager refunds, deductions and voids").isChecked(), true);
  assert.equal(await toggle("New requests from the landlord").count(), 0);
  assert.deepEqual([...saved.keys()], [landlord, manager.id]);
  assert.ok("outgoing" in saved.get(manager.id).options && !("outgoing" in saved.get(landlord).options));
  await press("Turn off reminders");
  await shared.getByRole("button", { name: "Turn on reminders" }).waitFor();
  assert.deepEqual([...saved.keys()], [landlord]);
  assert.equal(await shared.evaluate(() => localStorage.mockPush), "1"); // The shared portfolio still uses it.
  await press("Menu");
  await press("Requests");
  await press("Add request");
  await shared.getByRole("button", { name: "Show all fields" }).click();
  await shared.getByLabel("Title").fill("Fix the tap");
  await press("Save");
  await shared.getByText("Fix the tap").first().waitFor();
  assert.equal(activity.length, 1);
  // Access has ended since the alert was sent.
  access.accepted = false;
  await shared.goto(url + "/?reminder=overdue&portfolio=" + landlord);
  await shared.waitForFunction(() => !location.search);
  assert.equal(await shared.getByText("Managing landlord@example.org’s portfolio").count(), 0);
  assert.deepEqual(errors, []);
  console.log("Mobile reminders, settings, badge, links, shared portfolios, Brave recovery and iPhone guidance passed.");
} finally {
  await browser.close();
}
