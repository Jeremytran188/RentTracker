import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const mode = process.argv[2];
assert(["mock", "register", "workflow"].includes(mode), "Choose mock, register or workflow");
const mock = mode === "mock";
const url = mock ? "http://127.0.0.1:3219" : process.env.RENTTRACKER_TEST_URL;
const email = mock ? "release@example.org" : process.env.RELEASE_EMAIL;
const password = mock ? "synthetic-password" : process.env.RELEASE_PASSWORD;
const backend = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!mock) {
  assert(email && password && url && backend, "Missing release settings");
  assert(new URL(url).origin === url && url.startsWith("https://"));
  assert(/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(backend));
}

const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage({ locale: "en-US", serviceWorkers: "block" });
  page.setDefaultTimeout(15000);
  let portfolio;
  await page.route("**/*", async route => {
    const req = route.request();
    const target = new URL(req.url());
    if (target.origin === url) return route.continue();
    if (!mock) return target.origin === backend ? route.continue() : route.abort();
    const user = { id: "release", email, user_metadata: { language: "en" } };
    const reply = json => route.fulfill({ json });
    switch (target.pathname) {
      case "/auth/v1/signup": return reply(user);
      case "/auth/v1/token":
        return reply({ user, access_token: "mock", refresh_token: "mock", expires_in: 3600, token_type: "bearer" });
      case "/auth/v1/logout": return route.fulfill({ status: 204 });
      case "/rest/v1/portfolios":
        if (req.method() !== "GET") portfolio = { ...portfolio, ...req.postDataJSON() };
        return reply(portfolio ? [portfolio] : []);
      default: return reply([]);
    }
  });
  const click = name => page.getByRole("button", { name, exact: true }).click();
  const field = name => page.locator(`dialog [name="${name}"]`);
  const submit = async () => {
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.locator("form .primary").click();
  };
  await page.goto(url);
  assert.equal(new URL(page.url()).origin, url);
  if (mode !== "workflow") {
    await click("Register");
    await submit();
    await page.getByText("Check your email for a link.").waitFor();
    if (!mock) console.log("Registration submitted. Confirm the email and verify the landing URL before workflow.");
  }
  if (mode !== "register") {
    await submit();
    await page.getByText("Welcome to RentTracker", { exact: true }).waitFor();
    await click("Properties");
    await click("Add property");
    await field("name").fill("Release house");
    await field("address").fill("1 Example Road");
    await field("layout").selectOption("whole");
    await click("Save");
    await page.getByRole("heading", { name: "Release house" }).waitFor();
    await click("Tenants");
    await click("Add tenant");
    await field("name").fill("Release renter");
    await click("Save tenant");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await click("Agreements");
    await click("Add agreement");
    await field("property").selectOption({ label: "Release house" });
    await field("room").selectOption({ index: 1 });
    await field("tenant").selectOption({ label: "Release renter" });
    await field("amount").fill("520");
    await field("sharing").selectOption("included");
    await click("Review");
    await click("Confirm");
    await click("Record first payment");
    await click("Save");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await page.reload();
    await click("Reports");
    await page.locator(".summary strong").first().waitFor();
    assert.equal(await page.locator(".summary strong").first().innerText(), "$520.00");
    await click("Payment history");
    await page.getByText(/Release renter/).filter({ visible: true }).first().waitFor();
    await click("Settings");
    await click("Sign out");
    await page.locator(".auth input").first().waitFor();
    console.log(mock ? "Mocked release workflow passed" : "Live release workflow passed");
  }
} finally {
  await browser.close();
}
