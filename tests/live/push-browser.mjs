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
  await page.goto(url);
  assert.equal(await page.evaluate(async () => {
    const manifest = document.querySelector("link[rel=manifest]");
    return (await (await fetch(manifest.href)).json()).display;
  }), "standalone");
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill("test-only");
  await click("Sign in");
  await click("Turn on reminders");
  assert.ok(await page.evaluate(async () => (await navigator.serviceWorker.ready).active.scriptURL.endsWith("/sw.js")));
  await page.waitForFunction(() => window.badge === 1);
  assert.equal(prefs.hour, 9);
  assert.equal(prefs.options.details, false);
  await click("Menu");
  await click("Settings");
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
  console.log("Mobile reminders, settings, badge, links, Brave recovery and iPhone guidance passed.");
} finally {
  await browser.close();
}
