const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");

async function run() {
  const browser = await chromium.launch({ channel: "msedge" });
  try {
    const page = await browser.newPage({ locale: "vi-VN" });
    page.setDefaultTimeout(7000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const url = process.env.RENTTRACKER_TEST_URL || "http://localhost:3000";
    page.on("request", req => {
      if (new URL(req.url()).origin !== new URL(url).origin && /^https?:/.test(req.url())) errors.push(req.url());
    });
    await page.goto(url, { timeout: 30000 });
    const wait = code => page.locator('html[lang="' + code + '"] h1').waitFor();
    await wait("vi");
    const select = page.locator(".shell .language select:visible");
    await select.selectOption("ja");
    await wait("ja");
    await page.reload();
    await wait("ja");
    await page.locator(".welcome-options button").last().click();
    assert.equal(await page.locator(".profile small").innerText(), "一時プレビュー");
    await page.locator(".demo-guide header button").click();
    const nav = page.locator("nav button");
    await nav.nth(1).click();
    await page.locator(".top .primary").click();
    const input = page.locator('dialog [name="name"]');
    await input.fill("Rent {{name}} Nguyễn");
    for (const code of ["ko", "zh-CN", "vi", "en"]) {
      await page.locator("dialog .language select").selectOption(code);
      await wait(code);
      assert.equal(await input.inputValue(), "Rent {{name}} Nguyễn");
      assert.equal(await page.locator('dialog [name="layout"]').inputValue(), "rooms");
    }
    await page.locator('dialog [name="address"]').fill("4 Main St");
    await page.locator('dialog [name="layout"]').selectOption("whole");
    await page.locator("dialog .primary").click();
    await page.locator("dialog[open]").waitFor({ state: "hidden" });
    for (const code of ["vi", "zh-CN", "ja", "ko", "en"]) {
      await select.selectOption(code);
      await wait(code);
      const dict = Object.assign({}, ...Object.values(require("../app/locales/" + code + ".json")));
      for (const [i, name] of ["Dashboard","Properties","Tenants","Agreements","Payments","Bills","Deposits","Requests","Expenses","Settings"].entries()) {
        await page.locator("nav").getByRole("button", { name: dict[name], exact: true }).click();
        await page.getByRole("heading", { name: dict[name], exact: true, level: 1 }).waitFor();
        if (name === "Settings") {
          assert.equal(await select.count(), 1);
          assert.equal(await page.locator(".currency-picker").count(), 0);
        }
        if (name === "Properties") {
          await page.getByText(dict["Whole property"], { exact: true }).waitFor();
          await page.getByRole("heading", { name: "Rent {{name}} Nguyễn", exact: true }).waitFor();
        }
        if (!i) {
          assert.equal(await page.locator(".portfolio-currencies summary").innerText(),
            dict["{{properties}} properties · {{currencies}} currencies"]
              .replace("{{properties}}", "5").replace("{{currencies}}", "2"));
          assert.match(await page.locator("main").innerText(), /Maya Chen/);
          assert.match(await page.locator(".metric strong").first().innerText(), /1[.,]170/);
          for (const amount of await page.locator(".metric strong").allTextContents()) {
            assert.match(amount, /AUD/);
            assert.match(amount, /USD/);
            assert.doesNotMatch(amount, /\$/);
          }
        }
        for (const width of [360, 768, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          if (name === "Dashboard") {
            assert.ok(await page.locator(".fx-options input").first().evaluate(input =>
              input.scrollWidth <= input.clientWidth));
            const tabs = page.locator(".dashboard-tabs button");
            assert.deepEqual(await tabs.allTextContents(), ["Overview", "Income & expenses", "Outstanding"].map(key => dict[key]));
            assert.equal(await tabs.evaluateAll(items => new Set(items.map(item => item.offsetTop)).size), 1);
            for (const tab of [1, 2, 0]) {
              await tabs.nth(tab).click();
              if (tab === 0) {
                await page.getByRole("button", { name: dict["Current balances"] }).click();
                await page.locator(".balance-details .filter-toggle button").first().click();
              }
              const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
              if (extra > 0) errors.push([name, tab, code, width, extra]);
            }
          }
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
          if (overflow > 0) errors.push([name, code, width, overflow]);
        }
      }
    }
    assert.deepEqual(errors, []);
    console.log("Multilingual browser checks passed");
  } finally {
    await browser.close();
  }
}
run();
