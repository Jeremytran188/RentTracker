const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");

// A month in progress in one currency, with amounts long enough to test the layout.
async function checkStatement(browser) {
  const context = await browser.newContext({ locale: "en-US", viewport: { width: 1440, height: 900 } });
  try {
    const p = await context.newPage();
    p.setDefaultTimeout(7000);
    const lease = (i, start) => ({ id: "a" + i, room: "r" + i, tenant: "t" + i, start, end: "", deposit: 0, currency: "VND",
      depositType: "Security", advance: true, arrangements: {}, terms: [{ start, due: start, amount: 1255000000, frequency: "Monthly" }] });
    const rent = (id, agreement, date, amount) => ({ id, agreement, date, amount, kind: "Rent", method: "Cash", created: 1 });
    const data = { requests: [],
      bills: [{ id: "b", property: "p0", kind: "Electricity", start: "2026-11-01", end: "2026-11-30", due: "2026-12-02", amount: 999999999, currency: "VND",
        shares: [{ agreement: "a0", amount: 999999999 }] }],
      properties: [{ id: "p0", name: "Saigon", address: "Example Street", currency: "VND" }],
      rooms: ["r0", "r1"].map(id => ({ id, name: id, property: "p0" })),
      tenants: [{ id: "t0", name: "Taylor" }, { id: "t1", name: "Robin" }],
      agreements: [lease(0, "2026-11-01"), lease(1, "2026-11-20")],
      entries: [rent("e0", "a0", "2026-11-01", 1255000000), rent("e1", "a1", "2026-11-20", 1255000000), rent("e2", "a0", "2026-12-01", 1254990000)],
      expenses: [{ id: "x", property: "p0", currency: "VND", category: "Repair", amount: 2511000000, incurred: "2026-12-02", paid: "2026-12-02", created: 1 }] };
    await p.clock.setFixedTime(new Date("2026-12-05T10:00:00"));
    await p.addInitScript(data => localStorage.setItem("renttracker-v1", JSON.stringify({ data, revision: 1 })), data);
    await p.goto(process.env.RENTTRACKER_TEST_URL || "http://127.0.0.1:3000");
    const button = name => p.getByRole("button", { name, exact: true }).click();
    await button("Income & expenses");
    const amounts = p.locator("main dl dd");
    await amounts.first().waitFor();
    assert.deepEqual(await amounts.allTextContents(), ["1,254,990,000", "0", "-2,511,000,000", "0", "-1,256,010,000",
      "1,255,000,000", "1,254,990,000", "10,000"]);
    const collection = await p.locator("main dl").last().locator("..").innerText();
    // Rent due on Dec 20 is upcoming, and a shortfall never rounds up to 100%.
    assert.match(collection, /Rent due so far[\s\S]*Collection rate\s*99\.9%/);
    assert.match(collection, /Upcoming: VND\s1,255,000,000 due by Dec 20, 2026/);
    assert.match(collection, /Rent received vs\. Nov 1\s–\s5, 2026: 0%/);
    const checkAmounts = async selector => {
      assert.ok(await p.locator(selector).count());
      for (const width of [320, 375, 600, 768, 900, 980, 1024, 1100, 1200, 1440]) {
        await p.setViewportSize({ width, height: 900 });
        assert.deepEqual(await p.locator(selector).evaluateAll(cells => cells.filter(cell => {
          const range = document.createRange();
          range.selectNodeContents(cell);
          return new Set(Array.from(range.getClientRects(), box => Math.round(box.top))).size > 1;
        }).map(cell => cell.textContent)), [], "Split amounts at " + width);
        assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Overflow at " + width);
        assert.ok(await p.locator("main table").evaluateAll(tables => tables.every(table =>
          table.parentElement.scrollWidth <= table.parentElement.clientWidth)), "Clipped table at " + width);
      }
    };
    await checkAmounts("main dd, main td strong");
    // The link lists only the rent behind the figure, not the late bill or rent due on Dec 20.
    await button("View overdue rent");
    await p.getByRole("heading", { name: "VND\u00a010,000 outstanding" }).waitFor();
    assert.equal(await p.locator(".line").count(), 1);
    await p.goBack();
    await amounts.first().waitFor();
    // Rent due today is unpaid but not overdue, so there is nothing to open.
    await p.clock.setFixedTime(new Date("2026-12-01T10:00:00"));
    await p.reload();
    await button("Income & expenses");
    await amounts.first().waitFor();
    assert.equal(await amounts.last().innerText(), "10,000");
    assert.equal(await p.getByRole("button", { name: "View overdue rent" }).count(), 0);
  } finally { await context.close(); }
}

// Money comes first, then only what needs attention. Every count opens a list with the same number of records.
async function checkOverview(browser) {
  const context = await browser.newContext({ locale: "en-US", viewport: { width: 1440, height: 900 } });
  try {
    const p = await context.newPage();
    p.setDefaultTimeout(7000);
    const lease = (i, start) => ({ id: "a" + i, room: "r" + i, tenant: "t" + i, start, end: "", deposit: 0, currency: "VND",
      depositType: "Security", advance: true, arrangements: {}, terms: [{ start, due: start, amount: 10000, frequency: "Monthly" }] });
    const bill = (i, due, amount, agreement = "a0") => ({ id: "b" + i, property: "p", kind: "Custom", label: "Cost " + i, start: "2026-12-10",
      end: "2026-12-10", due, amount, currency: "VND", split: "Manual", shares: [{ agreement, amount }] });
    const cost = (i, more) => ({ id: "x" + i, property: "p", currency: "VND", category: "Repair", title: "Cost " + i, amount: 1000, share: 0,
      responsibility: "Landlord", incurred: "2026-12-10", paid: "2026-12-10", due: "", bill: "", created: i, photos: [], ...more });
    const request = (i, more) => ({ id: "q" + i, property: "p", room: "r0", tenant: "t0", agreement: "a0", title: "Job " + i, category: "Repair",
      status: "New", priority: "Normal", photos: [], timeline: [], date: "2026-12-10", created: i, ...more });
    const data = { properties: [{ id: "p", name: "Saigon", address: "Example Street", currency: "VND" }],
      rooms: ["r0", "r1"].map(id => ({ id, name: id, property: "p" })), tenants: [{ id: "t0", name: "Taylor" }, { id: "t1", name: "Robin" }],
      agreements: [lease(0, "2026-12-30"), lease(1, "2026-12-31")], entries: [],
      bills: [{ ...bill(0, "2026-12-05", 12550000000), expense: "x0" }, bill(1, "2026-12-30", 1000), bill(2, "2027-01-20", 2500, "a1")],
      // The tenant owes the first cost, so only the provider's invoice is the landlord's to pay.
      expenses: [cost(0, { amount: 12550000000, share: 12550000000, responsibility: "Tenant", tenant: "t0", agreement: "a0", room: "r0" }),
        cost(1, { paid: "", due: "2026-12-20", bill: "b2" })],
      requests: [request(0, { due: "2027-01-02" }), request(1), request(2, { status: "Completed" })] };
    await p.clock.setFixedTime(new Date("2026-12-30T10:00:00"));
    await p.addInitScript(data => localStorage.setItem("renttracker-v1", JSON.stringify({ data, revision: 1 })), data);
    await p.goto(process.env.RENTTRACKER_TEST_URL || "http://127.0.0.1:3000");
    const metrics = p.locator(".metric"), attention = p.locator("article").filter({ has: p.getByRole("heading", { name: "Needs attention" }) });
    await metrics.first().waitFor();
    const top = async locator => (await locator.boundingBox()).y;
    assert.ok(await top(metrics.first()) < await top(attention) && await top(attention) < await top(p.locator(".columns")));
    // An overdue bill is as visible as overdue rent.
    assert.match(await metrics.nth(1).innerText(), /Unpaid bills\s+VND\s12,550,001,000\s+1 overdue · 1 due today · VND\s2,500 due later/);
    assert.deepEqual(await metrics.locator("strong").evaluateAll(all => all.map(x => x.classList.contains("late-amount"))), [false, true, false, false]);
    const items = attention.getByRole("button");
    const labels = (await items.allInnerTexts()).map(text => text.replace(/\s+/g, " "));
    assert.deepEqual(labels, ["Requests due soon 1", "Unpaid invoices · 1 overdue 1", "All open requests 2"]);
    for (const [i, label] of labels.entries()) {
      await items.nth(i).click();
      const count = label.match(/\d+$/)[0];
      if (label.includes("invoices")) await p.getByRole("heading", { name: "Expenses (" + count + ")" }).waitFor();
      else {
        await p.getByRole("button", { name: "Mark as done" }).first().waitFor();
        assert.equal(String(await p.getByRole("button", { name: "Mark as done" }).count()), count);
        // No overdue requests is good news, so the zero isn't red.
        assert.equal(await p.locator("main [data-alert=true]").count(), 0);
      }
      await p.goBack();
      await metrics.first().waitFor();
    }
    for (const width of [320, 375, 480, 600, 601, 768, 900, 961, 1024, 1100, 1280, 1440]) {
      await p.setViewportSize({ width, height: 900 });
      assert.deepEqual(await metrics.locator("strong").evaluateAll(all => all.filter(strong => {
        const range = document.createRange(), texts = document.createTreeWalker(strong, NodeFilter.SHOW_TEXT);
        while (texts.nextNode()) {
          range.selectNodeContents(texts.currentNode);
          if (new Set(Array.from(range.getClientRects(), box => Math.round(box.top))).size > 1) return true;
        }
        return strong.scrollWidth > strong.clientWidth;
      }).map(strong => strong.textContent)), [], "Split or clipped amount at " + width);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Overflow at " + width);
    }
  } finally { await context.close(); }
}

// The button's number, amount and the list it opens must always agree.
async function checkUnpaidBills(browser) {
  const context = await browser.newContext({ locale: "en-US" });
  try {
    const p = await context.newPage();
    p.setDefaultTimeout(7000);
    const terms = [{ start: "2026-11-01", due: "2026-11-01", amount: 100000, frequency: "Monthly" }];
    const lease = (i, property, currency) => ({ id: "a" + i, room: "r" + i, tenant: "t" + i, start: "2026-11-01", end: "", deposit: 0,
      currency, depositType: "Security", advance: true, arrangements: {}, terms });
    const bill = (id, kind, due, shares, more) => ({ id, kind, property: "p0", currency: "USD", start: "2026-11-01", end: "2026-11-30", due,
      split: "Manual", shares: shares.map(([agreement, amount]) => ({ agreement, amount })), amount: shares.reduce((n, s) => n + s[1], 0), ...more });
    const pay = (target, amount) => ({ id: target, agreement: target.split(":")[1], target, amount, kind: "Bill", date: "2026-12-12", method: "Cash", created: 1 });
    const data = { requests: [], properties: [{ id: "p0", name: "Oak", address: "1 Oak St", currency: "USD" }, { id: "p1", name: "Saigon", address: "1 Le Loi", currency: "VND" }],
      rooms: ["p0", "p0", "p1"].map((property, i) => ({ id: "r" + i, name: "Room " + i, property })),
      tenants: ["Taylor", "Robin", "Linh"].map((name, i) => ({ id: "t" + i, name })),
      agreements: [lease(0, "p0", "USD"), lease(1, "p0", "USD"), lease(2, "p1", "VND")],
      bills: [
        bill("part", "Water", "2026-12-10", [["a0", 15000], ["a1", 15000]]),
        bill("old", "Electricity", "2026-11-15", [["a0", 4000]]),
        bill("today", "Gas", "2026-12-30", [["a1", 1000]]),
        bill("later", "Wi-Fi", "2027-01-05", [["a0", 2000]]),
        bill("fee", "Custom", "2026-12-10", [["a0", 5000]], { label: "Parking", provider: "none" }),
        bill("vnd", "Water", "2026-12-10", [["a2", 100000]], { property: "p1", currency: "VND" }),
      ],
      entries: [pay("part:a0", 15000), pay("fee:a0", 5000)],
      expenses: [{ id: "x", bill: "part", property: "p0", currency: "USD", category: "Utilities", amount: 30000, incurred: "2026-12-01", paid: "2026-12-11", created: 1 }] };
    let published = "2026-12-30";
    await p.route("**/api/rates?*", r => {
      const query = new URL(r.request().url()).searchParams;
      const rows = [];
      for (let date = query.get("from"); date <= query.get("to") && date <= published; date = new Date(Date.parse(date) + 864e5).toISOString().slice(0, 10))
        rows.push({ date, quote: "VND", rate: 25000 });
      return r.fulfill({ json: { persistent: true, rows } });
    });
    await p.clock.setFixedTime(new Date("2026-12-30T10:00:00"));
    await p.addInitScript(data => localStorage.setItem("renttracker-v1", JSON.stringify({ data, revision: 1 })), data);
    await p.goto(process.env.RENTTRACKER_TEST_URL || "http://127.0.0.1:3000");
    const button = name => p.getByRole("button", { name, exact: true }).click();
    const unpaid = p.getByRole("button", { name: /^View \d+ unpaid bill/ });
    const label = async () => (await unpaid.innerText()).trim();
    await button("Income & expenses");
    await p.getByRole("group", { name: "Currency", exact: true }).getByRole("button", { name: /^USD/ }).click();
    // Parking has no invoice behind it, so it isn't a repayment.
    const card = p.locator("main dl").first();
    assert.deepEqual(await card.locator("dd").allInnerTexts(), ["0.00", "50.00", "0.00", "-300.00", "+150.00", "-100.00"]);
    assert.match(await card.innerText(), /Other income[\s\S]*Expenses you paid[\s\S]*Paid back by tenants\s*View 3 unpaid bills/);
    // Part-paid, due today and last month's bills count. The one due in January doesn't.
    assert.equal(await label(), "View 3 unpaid bills worth 200.00");
    for (const width of [320, 375, 1440]) {
      await p.setViewportSize({ width, height: 900 });
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Overflow at " + width);
    }
    // Late rent is owed in both currencies, so the link opens only the selected one.
    const late = async () => {
      await button("View overdue rent");
      await p.getByRole("heading", { name: "Payments", exact: true, level: 1 }).waitFor();
      const rows = await p.locator(".line").allInnerTexts();
      assert.ok(rows.every(row => /29 days late/.test(row)), rows.join());
      await p.goBack();
      return rows.map(row => row.match(/Taylor|Robin|Linh/)[0]).sort();
    };
    assert.deepEqual(await late(), ["Robin", "Taylor"]);
    const listed = async () => {
      await p.getByRole("heading", { name: "Bills", exact: true, level: 1 }).waitFor();
      return (await p.locator("main article h2").allInnerTexts()).sort();
    };
    await unpaid.click();
    assert.deepEqual(await listed(), ["Electricity · Oak", "Gas · Oak", "Water · Oak"]);
    await button("Filters");
    assert.equal(await p.getByRole("combobox", { name: "Payment status" }).inputValue(), "All unpaid");
    await p.goBack();
    await p.getByRole("group", { name: "Currency", exact: true }).getByRole("button", { name: /^VND/ }).click();
    assert.equal(await label(), "View 1 unpaid bill worth 100,000");
    await unpaid.click();
    assert.deepEqual(await listed(), ["Water · Saigon"]);
    await p.goBack();
    const reporting = p.getByRole("combobox", { name: "Convert totals to" });
    await reporting.click();
    await reporting.fill("USD");
    await reporting.press("Enter");
    await p.getByRole("button", { name: "View 4 unpaid bills worth 204.00", exact: true }).waitFor();
    // Converted totals cover every currency, so the link does too.
    assert.deepEqual(await late(), ["Linh", "Robin", "Taylor"]);
    // An earlier period shows the same debts. Without today's rate, only the amount is left out.
    published = "2026-11-30";
    await p.reload();
    await button("Income & expenses");
    await p.getByRole("combobox", { name: "Period", exact: true }).selectOption("Last month");
    await p.getByRole("button", { name: "View 4 unpaid bills", exact: true }).click();
    assert.equal((await listed()).length, 4);
  } finally { await context.close(); }
}

async function run() {
  const browser = await chromium.launch({ channel: "msedge" });
  try {
    const p = await browser.newPage({ locale: "en-US" });
    p.setDefaultTimeout(7000);
    const errors = [];
    p.on("pageerror", e => errors.push(e.message));
    let missing = false;
    await p.route("**/api/rates?*", r => {
      const query = new URL(r.request().url()).searchParams;
      const date = query.get("to");
      return r.fulfill({ json: { persistent: true, rows: missing ? [] : [{ date, quote: "VND", rate: 25000 }] } });
    });
    await p.goto(process.env.RENTTRACKER_TEST_URL || "http://127.0.0.1:3000");
    const button = name => p.getByRole("button", { name, exact: true }).click();
    const field = name => p.locator('dialog [name="' + name + '"]');
    const value = async name => field(name).inputValue();
    const reporting = p.getByRole("combobox", { name: "Convert totals to" });
    async function pick(input, query) {
      await input.click();
      await input.fill(query || "convert");
      await input.press("Enter");
    }
    const state = () => p.evaluate(() => JSON.parse(localStorage.getItem("renttracker-v1")).data);
    const profile = p.locator(".profile small");
    assert.doesNotMatch(await profile.innerText(), /· [A-Z]{3}$/);
    await button("Settings");
    assert.equal(await p.locator(".currency-picker").count(), 0);
    await button("Dashboard");
    await button(/^Set up my first rental/);
    await button("Add property");
    await field("name").fill("Saigon");
    await field("address").fill("Example Street");
    await field("country").selectOption("VN");
    assert.equal(await value("currency"), "VND");
    const currency = p.getByRole("combobox", { name: "Currency", exact: true });
    await pick(currency, "yen");
    assert.equal(await value("currency"), "JPY");
    await pick(currency, "dong");
    assert.equal(await value("currency"), "VND");
    await field("layout").selectOption("whole");
    await button("Save");
    await button("Rent out");
    assert.doesNotMatch(await profile.innerText(), /· VND$/);
    assert.equal(await p.evaluate(() => {
      const key = Object.keys(localStorage).find(k => k.startsWith("renttracker-currency:"));
      return JSON.parse(localStorage.getItem(key)).defaultCurrency;
    }), "VND");
    await field("name").fill("Taylor");
    assert.equal(await field("amount").getAttribute("inputmode"), "numeric");
    await field("amount").pressSequentially("12525000");
    assert.equal(await value("amount"), "12.525.000");
    await field("amount").selectText();
    await field("amount").press("Control+c");
    await field("amount").fill("");
    await field("amount").press("Control+v");
    assert.equal(await value("amount"), "12.525.000");
    await field("amount").evaluate(input => input.setSelectionRange(3, 3));
    await field("amount").press("Backspace");
    assert.equal(await value("amount"), "1.525.000");
    assert.equal(await field("amount").evaluate(input => input.selectionStart), 1);
    await field("amount").fill("15.000.000");
    await field("sharing").selectOption("no");
    await button("Review");
    assert.match(await p.locator(".preview").innerText(), /VND\s15,000,000/);
    await button("Confirm");
    assert.equal(await p.locator(".move-in-row").count(), 1);
    await button("Record rent");
    assert.equal(await value("amount"), "15.000.000");
    assert.equal(await field("conversionMode").count(), 0);
    await field("amount").fill("10000000");
    await button("Save");
    await p.locator("dialog").waitFor({ state: "hidden" });
    const payment = (await state()).entries[0];
    assert.equal(payment.currency, "VND");
    assert.equal(payment.fx, undefined);
    await button("Payments");
    await button("Payment history");
    await p.locator(".history-row summary").first().click();
    await button("Edit conversion");
    await field("conversionMode").selectOption("Actual amount");
    const quote = p.getByRole("combobox", { name: "Reporting currency", exact: true });
    await pick(quote, "AUD");
    await field("actual").pressSequentially("10000.25");
    assert.equal(await value("actual"), "10,000.25");
    await field("actual").fill("10000");
    await field("actual").blur();
    assert.equal(await value("actual"), "10,000.00");
    await field("actual").fill("10,000.25");
    assert.equal(await value("actual"), "10,000.25");
    await field("actual").press("6");
    assert.equal(await field("actual").evaluate(input => input.validity.valid), false);
    await pick(quote, "USD");
    await field("actual").fill("398.25");
    await button("Save");
    await p.locator("dialog").waitFor({ state: "hidden" });
    const db = await state();
    assert.equal(db.entries[0].amount, 10000000);
    assert.equal(db.entries[0].fx.actual, 39825);
    // Original amounts must leave a way back to conversion even with one currency.
    await button("Dashboard");
    await pick(reporting, "USD");
    await p.locator(".metric strong").getByText("USD\u00a0398.25").waitFor();
    await pick(reporting, "");
    assert.equal(await reporting.inputValue(), "Don’t convert");
    await reporting.click();
    // The list must open below the input because the input is also the search box.
    const input = await reporting.boundingBox();
    const list = await p.getByRole("listbox", { name: "Convert totals to" }).boundingBox();
    assert.ok(list.y >= input.y + input.height);
    await reporting.fill("unmatched");
    await p.getByText("No matching currencies").waitFor();
    await reporting.press("Escape");
    assert.equal(await reporting.inputValue(), "Don’t convert");
    assert.match(await p.locator(".metrics").innerText(), /VND\s10,000,000/);
    await pick(reporting, "USD");
    await p.locator(".metric strong").getByText("USD\u00a0398.25").waitFor();
    await pick(reporting, "");
    // Include a legacy USD agreement for the same tenant.
    await p.evaluate(db => {
      const a = db.agreements[0];
      db.properties.push({ id: "p", name: "US", address: "Sample" });
      db.rooms.push({ id: "r", name: "Studio", property: "p" });
      db.agreements.push({ ...a, currency: undefined, room: "r", id: "a", terms: [{...a.terms[0], amount: 90000}] });
      db.entries.push({ id: "e", kind: "Rent", agreement: "a", amount: 50000, date: a.start, created: 1 });
      localStorage.setItem("renttracker-v1", JSON.stringify({ data: db, revision: 5 }));
    }, db);
    await p.reload();
    await button("Dashboard");
    await button("Income & expenses");
    const cards = p.getByRole("group", { name: "Currency", exact: true });
    const vnd = cards.getByRole("button", { name: /^VND/ });
    const usd = cards.getByRole("button", { name: /^USD/ });
    const amounts = p.locator("main dl dd");
    assert.equal(await cards.getByRole("button").count(), 2);
    assert.match(await usd.innerText(), /^USD\s+Net income\s+500\.00\s+Unpaid rent 400\.00$/);
    await vnd.click();
    // One choice controls the totals as well as the charts.
    assert.equal(await amounts.first().innerText(), "10,000,000");
    assert.equal(await usd.getAttribute("aria-pressed"), "false");
    assert.ok(await vnd.evaluate(el => el === document.activeElement));
    await p.getByRole("heading", { name: "Monthly rent received · VND" }).waitFor();
    // Name the properties because each currency covers different ones.
    const source = p.getByText(/^Properties in /);
    assert.equal(await source.innerText(), "Properties in VND: Saigon");
    await usd.click();
    assert.equal(await source.innerText(), "Properties in USD: US");
    assert.equal(await amounts.first().innerText(), "500.00");
    await vnd.click();
    await button("Payment history");
    assert.equal(await p.evaluate(() => history.state.rental.filters.currency), "VND");
    await p.goBack();
    await vnd.waitFor();
    assert.equal(await vnd.getAttribute("aria-pressed"), "true");
    await pick(reporting, "USD");
    await amounts.first().getByText("898.25").waitFor();
    assert.deepEqual(await amounts.allTextContents(), ["898.25", "0.00", "0.00", "0.00", "898.25", "1,500.00", "900.00", "600.00"]);
    assert.match(await p.locator("main dl").last().locator("..").innerText(), /Collection rate\s*60%/);
    assert.equal(await cards.count(), 0);
    assert.equal(await source.count(), 0);
    await p.getByRole("heading", { name: "Monthly rent received · USD" }).waitFor();
    await pick(reporting, "");
    assert.equal(await vnd.getAttribute("aria-pressed"), "true");
    await pick(reporting, "USD");
    await amounts.first().getByText("898.25").waitFor();
    await button("Export CSV");
    const download = p.waitForEvent("download");
    await button(/^Transactions \(/);
    const csv = require("node:fs").readFileSync(await (await download).path(), "utf8");
    assert.match(csv, /"10000000".*"Money in","10000000","VND","398.25","USD".*"Actual amount"/);
    await button("Payments");
    await button(/^Due today/);
    await p.locator(".line").filter({ hasText: "Studio" }).waitFor();
    await p.locator(".line").filter({ hasText: "Saigon" }).getByRole("button", { name: /Record/ }).click();
    assert.equal(await value("amount"), "5.000.000");
    await p.keyboard.press("Escape");
    await button("Dashboard");
    await p.locator(".metric strong").getByText("USD\u00a0898.25").waitFor();
    await p.getByLabel("Property", { exact: true }).selectOption(db.properties[0].id);
    assert.match(await p.locator(".metrics").innerText(), /VND\s10,000,000/);
    await button("Payments");
    await button("Payment history");
    const receipt = p.locator(".history-row").filter({ hasText: "Saigon" });
    await receipt.locator("summary").click();
    await button("Edit conversion");
    await field("conversionMode").selectOption("Manual rate");
    await field("rate").fill("0.00004");
    await button("Save");
    await button("Dashboard");
    await button("Income & expenses");
    await amounts.first().getByText("900.00").waitFor();
    assert.equal(await reporting.inputValue(), "USD — US Dollar");
    await pick(reporting, "");
    missing = true;
    await p.setViewportSize({ width: 375, height: 800 });
    await reporting.click();
    await reporting.fill("yen");
    await p.getByRole("option", { name: /JPY/ }).click();
    await p.locator(".fx-warning").waitFor();
    await cards.waitFor();
    await p.setViewportSize({ width: 375, height: 800 });
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual((await cards.getByRole("button").allInnerTexts()).map(text => text.slice(0, 3)), ["USD", "VND"]);
    await pick(reporting, "");
    await button("Overview");
    await button("Current balances");
    await p.getByRole("heading", { name: "Occupancy" }).waitFor();
    await p.getByText("No prepaid rent, advance credit or deposits held.").waitFor();
    await p.evaluate(() => {
      const state = JSON.parse(localStorage.getItem("renttracker-v1"));
      state.data.entries.find(e => e.id === "e").amount = 270000;
      localStorage.setItem("renttracker-v1", JSON.stringify(state));
    });
    await p.reload();
    await button("Current balances");
    await p.getByText("Prepaid rent", { exact: true }).waitFor();
    assert.deepEqual(await p.locator("main tbody td").allTextContents(), ["USD\u00a01,800.00", "USD\u00a00.00", "USD\u00a00.00"]);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    // Older sessions stored the Income charts as Reports → Overview, and could be on the removed Outstanding tab.
    for (const [page, tab] of [["Reports", "Overview"], ["Reports", "Outstanding"], ["Dashboard", "Outstanding"]]) {
      await p.evaluate(([page, tab]) => {
        const { owner } = history.state.rental;
        history.replaceState({ rental: { owner, page, filters: { tab, property: "p" } } }, "");
      }, [page, tab]);
      await p.reload();
      await p.locator(".dashboard-tabs button[aria-pressed=true]").filter({ hasText: "Income" }).waitFor();
      assert.equal(await p.locator(".dashboard-property").inputValue(), "p");
      await p.getByRole("heading", { name: "Monthly rent received · USD" }).waitFor();
    }
    assert.deepEqual(errors, []);
    await checkStatement(browser);
    await checkUnpaidBills(browser);
    await checkOverview(browser);
    console.log("Mixed portfolio, payment overrides, report totals, CSV, dashboard and missing rates passed.");
  } finally { await browser.close(); }
}
run();
