const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");

async function run() {
  const browser = await chromium.launch({ channel: "msedge" });
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 }, locale: "en-US" });
  page.setDefaultTimeout(6000);
  const url = process.env.RENTTRACKER_TEST_URL || "http://127.0.0.1:3000";
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const button = (name, root = page) => root.getByRole("button", { name, exact: true }).click();
  const nav = name => button(name, page.locator("nav"));
  const dialog = page.locator("dialog[open]").first();
  const field = name => dialog.locator('[name="' + name + '"]');
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem("renttracker-v1")).data);
  const fit = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  try {
    await page.goto(url, { timeout: 30000 });
    await page.locator(".welcome-options").waitFor();
    await page.evaluate(() => {
      const data = { properties: [{ id: "p", name: "Oak", currency: "VND" }],
        rooms: [{ id: "r", property: "p", name: "101" }],
        tenants: [{ id: "t", name: "Sam" }], agreements: [], bills: [], entries: [] };
      localStorage.setItem("renttracker-v1", JSON.stringify({ revision: 1, data }));
      history.replaceState({ rental: { owner: "demo", page: "Properties", filters: {} } }, "");
    });
    await page.reload();
    await button("Actions for Oak");
    await button("Add expense");
    await field("title").fill("Roof waterproofing");
    await field("amount").fill("900000");
    await button("Save", dialog);
    const [cost] = (await stored()).expenses;
    assert.equal(cost.tenant, "");
    assert.equal(cost.room, "");
    assert.equal(cost.amount, 900000);
    await nav("Expenses");
    assert.match(await page.locator("main").innerText(), /Roof waterproofing/);
    await page.setViewportSize({ width: 375, height: 740 });
    await fit();
    await page.setViewportSize({ width: 1366, height: 900 });
    await nav("Properties");
    await button("Actions for Oak · 101");
    await button("Add request");
    await field("title").fill("Desk");
    await field("tenant").selectOption("t");
    await field("category").selectOption("Purchase");
    await field("estimate").fill("400000");
    await field("conditional").check();
    await field("note").fill("Before move-in");
    await button("Save", dialog);
    await button("Rent out");
    await field("tenant").selectOption("t");
    assert.ok(await dialog.getByRole("checkbox", { name: /Desk/ }).isChecked());
    await field("amount").fill("5000000");
    await field("sharing").selectOption("no");
    await button("Review", dialog);
    await button("Confirm", dialog);
    const { requests, agreements } = await stored();
    assert.equal(requests[0].agreement, agreements[0].id);
    await nav("Requests");
    await button("Add to inventory");
    await button("Save", dialog);
    assert.equal((await stored()).agreements[0].inventory[0].name, "Desk");
    await button("Add expense");
    await field("amount").fill("500000");
    await field("responsibility").selectOption("Shared");
    await field("share").fill("150000");
    await button("Save", dialog);
    assert.equal((await stored()).bills.length, 0);
    await button("Edit request");
    await field("status").selectOption("Completed");
    await button("Save", dialog);
    await page.reload();
    await page.getByText("Over budget").first().waitFor();
    await page.locator("summary").filter({ hasText: "Expenses" }).first().click();
    await button("Create tenant bill");
    await button("Confirm", dialog);
    assert.equal((await stored()).bills[0].amount, 150000);
    await button("View bill");
    await page.getByText("Expense reimbursement").waitFor();
    await nav("Dashboard");
    await page.getByText("Net cash flow").waitFor();
    await nav("Requests");
    await page.setViewportSize({ width: 375, height: 740 });
    await fit();
    await button("Edit request");
    assert.ok(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth));
    await button("Cancel", dialog);
    const rows = [];
    await page.route("**/api/tenant-requests", route => {
      const { submission } = route.request().postDataJSON();
      if (submission) rows.push({ title: submission.title, created: Date.now(), status: "New" });
      return route.fulfill({ json: rows });
    });
    await page.goto(url + "/requests#owner/token", { timeout: 30000 });
    await page.getByLabel("Title").fill("Leaking tap");
    await button("Submit request");
    await page.getByText("Leaking tap").waitFor();
    await fit();
    assert.deepEqual(errors, []);
    console.log("Requests, landlord expenses, billing, handover and tenant form passed");
  } catch (error) {
    console.error(errors, (await page.locator("body").innerText()).slice(-1000));
    throw error;
  } finally { await browser.close(); }
}
run();
