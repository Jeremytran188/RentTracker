const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
async function run() {
  const browser = await chromium.launch({ channel: "msedge" });
  try {
    const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    p.setDefaultTimeout(5000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto("http://127.0.0.1:3000", { timeout: 30000 });
    const button = (name) =>
      p.getByRole("button", { name, exact: true }).click();
    const field = (k) => p.locator('dialog [name="' + k + '"]');
    const check = async () =>
      assert.ok(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        await p.locator("h1").innerText(),
      );
    await p.locator("h1").waitFor();
    await check();
    await button("Record payment");
    await field("agreement").selectOption("a0");
    await field("amount").fill("300");
    await button("Save");
    await p.locator(".value").filter({ hasText: "$220.00" }).first().waitFor();
    await button("Bills");
    await button("Add bill");
    await field("property").selectOption("p0");
    await field("kind").selectOption("Electricity");
    await field("amount").fill("180");
    const today = await p.evaluate(() =>
      new Date().toLocaleDateString("sv-SE"),
    );
    for (const k of ["start", "end", "due"]) await field(k).fill(today);
    await field("sharea0").check();
    await field("sharea3").check();
    await button("Review");
    await button("Confirm");
    await button("Deposits");
    await button("Deposit transaction");
    await field("agreement").selectOption("a0");
    await field("amount").fill("200");
    await button("Save");
    await p.getByText("Held $200.00", { exact: true }).waitFor();
    await button("Properties");
    await button("Add property");
    await field("name").fill("Test property");
    await field("address").fill("Test address");
    await button("Save");
    await p.getByText("Test property", { exact: true }).waitFor();
    await p.getByRole("button", { name: "+ Add room" }).last().click();
    await field("name").fill("Test room");
    await button("Save");
    await button("Tenants");
    await button("Add tenant");
    await field("name").fill("Test tenant");
    await button("Save");
    await p.locator("nav").getByText("Agreements").click();
    await button("Add agreement");
    await field("property").selectOption({ label: "Test property" });
    await field("room").selectOption({ index: 1 });
    await field("tenant").selectOption({ label: "Test tenant" });
    await field("amount").fill("520");
    await field("due").fill(today);
    await button("Review");
    await button("Confirm");
    await p.getByRole("heading", { name: /Test tenant/ }).waitFor();
    await p.getByRole("button", { name: "Schedule" }).last().click();
    await p.locator(".icon").first().click();
    assert.equal(await field("amount").inputValue(), "520");
    await button("Save");
    await p.getByText("Paid", { exact: true }).first().waitFor();
    await p.reload();
    await p.setViewportSize({ width: 375, height: 812 });
    for (const name of [
      "Dashboard",
      "Properties",
      "Tenants",
      "Agreements",
      "Payments",
      "Bills",
      "Deposits",
      "Reports",
      "Settings",
    ]) {
      await button("Menu");
      await p.locator("nav").getByRole("button", { name, exact: true }).click();
      await check();
    }
    assert.deepEqual(errors, []);
    console.log("Browser workflows passed");
  } finally {
    await browser.close();
  }
}
run();
