import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { empty } from "../../app/ledger.mjs";

// Run against a Supabase-configured build. Intercept all external requests.
const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage({ locale: "en-US", serviceWorkers: "block" });
  page.setDefaultTimeout(6000);
  const url = process.env.RENTTRACKER_TEST_URL || "http://127.0.0.1:3000";
  const user = { id: "personal", email: "manager@example.org", email_confirmed_at: "2026-01-01" };
  const accountUpdates = [];
  const shared = { id: "invite", owner: "shared", owner_email: "owner@example.org", accepted: false };
  let sent = [];
  let personal;
  await page.route("**/*", async (route) => {
    const request = route.request();
    const target = new URL(request.url());
    if (target.pathname === "/api/invitations") return route.fulfill({ status: 204 });
    if (target.pathname.includes("reminders")) assert.fail("Unexpected reminder request");
    if (target.origin === new URL(url).origin) return route.continue();
    const reply = (json) => route.fulfill({ json });
    if (target.pathname === "/auth/v1/token")
      return reply({ user, access_token: "mock", refresh_token: "mock", expires_in: 3600, token_type: "bearer" });
    if (target.pathname === "/rest/v1/portfolios") {
      if (request.method() === "POST") {
        assert.equal(personal, undefined);
        personal = request.postDataJSON();
        return reply([{ revision: personal.revision }]);
      }
      const owner = target.searchParams.get("owner").slice(3);
      if (owner === user.id) {
        if (request.method() === "PATCH") {
          assert.equal(target.searchParams.get("revision"), "eq." + personal.revision);
          personal = { ...personal, ...request.postDataJSON() };
        }
        return reply(personal ? [personal] : []);
      }
      return reply([{ owner, revision: 1, data: { ...empty(), properties: [{ id: "house", name: owner + " house" }] } }]);
    }
    if (target.pathname === "/rest/v1/portfolio_managers") {
      if (request.method() === "POST") {
        assert.equal(personal.owner, user.id);
        sent = [{ id: "out", ...request.postDataJSON(), expires_at: "2099-01-01" }];
      }
      if (request.method() === "DELETE") sent = [];
      return reply(sent);
    }
    if (target.pathname === "/auth/v1/user") {
      if (request.method() === "PUT") accountUpdates.push(request.postDataJSON());
      return reply(user);
    }
    if (target.pathname.endsWith("/rpc/shared_portfolios")) return reply(personal ? [shared] : []);
    if (target.pathname.endsWith("/rpc/accept_portfolio")) {
      shared.accepted = request.postDataJSON().invitation === shared.id;
      return reply(null);
    }
    return route.abort();
  });
  page.on("dialog", (dialog) => dialog.accept());
  const click = (name) => page.getByRole("button", { name, exact: true }).click();
  await page.goto(url + "/?sign-in");
  await page.getByLabel("Email").fill(user.email);
  await page.locator('[name="password"]').fill("test-only");
  await click("Sign in");
  await click("Settings");
  await page.getByText("You have no invitations to manage other portfolios.").waitFor();
  assert.equal(personal, undefined);
  assert.equal(await page.getByRole("heading", { name: "Email reminders" }).count(), 0);
  await page.setViewportSize({ width: 375, height: 812 });
  await click("Change email");
  await page.getByLabel("New email address").fill(user.email.toUpperCase());
  await click("Send confirmation");
  await page.getByText("Enter a different email address.").waitFor();
  assert.equal(accountUpdates.length, 0);
  await page.getByLabel("New email address").fill("new@example.org");
  await click("Send confirmation");
  await page.getByText("Check both your current and new inboxes to confirm the change.").waitFor();
  assert.deepEqual(accountUpdates.map(update => update.email), ["new@example.org"]);
  await page.getByText(user.email, { exact: true }).last().waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByLabel("Manager email").fill("Other@example.org");
  await click("Send invitation email");
  await page.getByText("other@example.org", { exact: false }).first().waitFor();
  assert.deepEqual(personal, { owner: user.id, revision: 1, data: empty() });
  await click("Properties");
  await click("Add property");
  await page.locator('input[name="name"]').fill("personal house");
  await page.locator('input[name="address"]').fill("99 Test Road");
  await click("Save");
  await page.getByRole("heading", { name: "personal house" }).waitFor();
  assert.equal(personal.revision, 2);
  await click("Settings");
  await click("Remove invitation");
  await click("Accept invitation");
  assert.deepEqual(sent, []);
  await click("Open portfolio");
  await page.getByText(/Managing owner@example.org/).waitFor();
  await click("Properties");
  await page.getByText("shared house", { exact: true }).filter({ visible: true }).first().waitFor();
  await click("Actions for shared house");
  assert.equal(await page.getByRole("button", { name: "Delete property" }).count(), 0);
  await page.keyboard.press("Escape");
  await click("Settings");
  assert.equal(await page.getByLabel("Manager email").count(), 0);
  assert.equal(await page.getByRole("heading", { name: "Email reminders" }).count(), 0);
  await page.setViewportSize({ width: 375, height: 812 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await click("Return to my portfolio");
  await click("Menu");
  await click("Properties");
  await page.getByRole("heading", { name: "personal house" }).waitFor();
  console.log("Shared access browser flow passed");
} finally {
  await browser.close();
}
