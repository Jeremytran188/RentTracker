const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
async function run() {
  const browser = await chromium.launch({ channel: "msedge" });
  try {
    const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    p.setDefaultTimeout(5000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(process.env.RENTTRACKER_TEST_URL || "http://127.0.0.1:3000", { timeout: 30000 });
    const charts = p.getByRole("region", { name: "Report charts" });
    const checkCharts = async () => {
      assert.equal(await charts.locator("article").count(), 3);
      assert.equal(await charts.locator("polyline").count(), 1);
      assert.match(await charts.innerText(), /Rent received by property/);
      assert.ok(await charts.locator("article").evaluateAll((cards) =>
        cards.every((card) => card.scrollWidth <= card.clientWidth)));
    };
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
    const intros = new Set();
    for (const page of ["Agreements", "Payments", "Bills", "Deposits"]) {
      await button(page);
      intros.add(await p.locator("article.setup p").innerText());
      assert.equal(await p.locator("article.setup button").innerText(), "Add property");
    }
    assert.equal(intros.size, 4);
    assert.equal(await p.locator("nav").getByText("Reports", { exact: true }).count(), 0);
    await button("Dashboard");
    await button(/^Explore with demo data/);
    const guide = p.locator(".demo-guide");
    const checkPointer = async () => {
      const pointer = p.locator("[data-guided]:focus .task-pointer");
      await pointer.waitFor();
      const box = await pointer.boundingBox();
      const target = await p.locator("[data-guided]").boundingBox();
      const viewport = p.viewportSize();
      assert.ok(box.x >= 0 && box.x + box.width <= viewport.width);
      assert.ok(box.y > target.y + target.height && box.y + box.height <= viewport.height);
      assert.ok(box.x < target.x + target.width / 2 && box.x + box.width > target.x + target.width / 2);
    };
    const checkReceipt = async (name, amount) => {
      const row = p.locator(".history-row[data-guided]:focus");
      await row.waitFor();
      assert.equal(await guide.count(), 0);
      assert.match(await row.innerText(), /Step 7 of 10 · Your recorded payment/);
      assert.ok((await row.innerText()).includes(name));
      assert.equal(await row.locator(":scope > strong").innerText(), amount);
      const box = await row.boundingBox();
      assert.ok(box.y >= 0 && box.y + box.height <= p.viewportSize().height);
      await check();
      await button("Continue");
    };
    const finishTour = async () => {
      assert.match(await guide.innerText(), /Step 8 of 10/);
      assert.match(await guide.innerText(), /Payment recorded/);
      assert.match(await guide.innerText(), /from Maya Chen/);
      await button("Continue");
      assert.match(await guide.innerText(), /Step 9 of 10/);
      assert.match(await guide.innerText(), /How to add a manager/);
      await button("Continue");
      assert.match(await guide.innerText(), /Step 10 of 10/);
      assert.match(await guide.innerText(), /Tour complete/);
      await button("Finish tour");
      assert.equal(await guide.count(), 0);
    };
    const filterReport = async (expectedBalance, totalIndex, total) => {
      await button("Open Income");
      assert.match(await guide.innerText(), /Step 6 of 10 · Income/);
      assert.match(await guide.innerText(), /find payments from Maya Chen/);
      await button("Show me where");
      await checkPointer();
      await button("Filters");
      const tenant = p.getByRole("combobox", { name: "Tenant", exact: true });
      await p.locator("select[data-guided]:focus").waitFor();
      await check();
      await tenant.selectOption({ label: "James Wilson" });
      assert.equal(await guide.count(), 0);
      await tenant.selectOption({ label: "Maya Chen" });
      assert.match(await guide.innerText(), /Step 6 of 10 · Income/);
      const received = await p.locator(".summary strong").first().innerText();
      assert.ok((await guide.innerText()).includes("Rent received is " + received));
      assert.match(await guide.innerText(), expectedBalance);
      await checkCharts();
      await checkCentered();
      assert.equal(await p.locator(".summary strong").nth(totalIndex).innerText(), total);
      assert.deepEqual(await p.locator(".dashboard-tabs button").allTextContents(), ["Overview", "Income", "Outstanding"]);
      await button("Open payment history");
    };
    assert.match(await guide.innerText(), /Add a property and a tenant/);
    const checkCentered = async () => {
      await guide.waitFor();
      assert.ok(await guide.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return el.matches(":modal") &&
          Math.abs(rect.left + rect.width / 2 - innerWidth / 2) < 2 &&
          Math.abs(rect.top + rect.height / 2 - innerHeight / 2) < 2;
      }));
    };
    await checkCentered();
    await button("End tour");
    assert.equal(await guide.count(), 0);
    await button("Properties");
    await p.getByLabel("Room status").selectOption("Occupied");
    assert.equal(await p.getByRole("button", { name: "View agreement" }).count(), 7);
    const harbour = p.locator("article").filter({ hasText: "Harbour View" });
    assert.match(await harbour.innerText(), /Room 101[\s\S]*Olivia Tran[\s\S]*AUD\s*800\.00/);
    await button("Agreements");
    await button("Filters");
    await p.getByLabel("Agreement status").selectOption("Active");
    assert.equal(await p.locator("article").count(), 7);
    await button("Payments");
    const olivia = /Olivia Tran[\s\S]*AUD\s*800\.00/;
    assert.match(await p.locator(".line").filter({ hasText: "Olivia Tran" }).innerText(), olivia);
    await button("Payment history");
    assert.match(await p.locator(".history-row").filter({ hasText: "Olivia Tran" }).innerText(), olivia);
    await button("Dashboard");
    await button("Outstanding");
    await button("Maya Chen");
    await button("View unpaid charges for Maya Chen");
    assert.equal(await p.locator(".line").count(), 1);
    assert.match(await p.locator(".line").innerText(), /Maya Chen[\s\S]*520.00/);
    await button("Dashboard");
    await button("Income");
    await button("Filters");
    await p.getByRole("combobox", { name: "Tenant", exact: true }).selectOption("t0");
    await button("Payment history");
    assert.equal(await p.locator(".history-row").count(), 1);
    assert.match(await p.locator(".history-row").innerText(), /Maya Chen/);
    await button("Dashboard");
    await p.locator(".metric").first().click();
    await button(/^Due today/);
    assert.equal(await p.locator("article h2").innerText(), "AUD\u00a00.00 · $480.00 outstanding");
    await button(/^Overdue/);
    await p.locator(".line .icon").first().click();
    await button("Save");
    await button("Payment history");
    assert.equal(await p.locator(".history-row").count(), 8);
    assert.match(await p.locator(".history-row").first().innerText(), /Maya Chen[\s\S]*520.00/);
    await button("View receipt");
    assert.equal(await p.locator(".history-row").count(), 1);
    assert.equal(await p.locator(".history-row details[open]").count(), 1);
    await button("Bills");
    assert.equal(await p.locator("article .wide").count(), 0);
    assert.equal(await p.getByText("Full bill", { exact: false }).filter({ visible: true }).count(), 1);
    await button("Filters");
    await p.getByRole("combobox", { name: "Tenant", exact: true }).selectOption("t0");
    assert.match(await p.locator("article").innerText(), /Full bill \$180\.00[\s\S]*Selected shares\s*\$90\.00/);
    await button("Properties");
    await button("Add property");
    await field("name").fill("Maple House");
    await field("address").fill("99 Test Road");
    await button("Save");
    const propertyLabels = await p.getByRole("combobox", { name: "Property", exact: true }).locator("option").allTextContents();
    assert.ok(propertyLabels.includes("Maple House · 99 Test Road"));
    assert.ok(propertyLabels.includes("Maple House · 24 Maple Street"));
    await button("Exit demo");
    await button(/^Explore with demo data/);
    await button("End tour");
    assert.equal(await p.locator(".metric").count(), 4);
    assert.match(await p.locator(".overview-caption").innerText(), /Showing 6 of 9/);
    for (const [label, count] of [["Overdue", 2], ["Due today", 1], ["Upcoming", 6], ["All", 6]]) {
      await p.locator(".overview-tabs button").filter({ hasText: label }).click();
      assert.equal(await p.locator(".list .line").count(), count);
    }
    const dashboardProperty = p.locator(".dashboard-property");
    await dashboardProperty.selectOption("p0");
    await button("Income");
    await button("Filters");
    assert.equal(await p.getByLabel("Property", { exact: true }).count(), 1);
    await p.getByLabel("Tenant", { exact: true }).selectOption("t0");
    await p.getByLabel("As of", { exact: true }).fill("2000-01-01");
    await button("Outstanding");
    assert.equal(await dashboardProperty.inputValue(), "p0");
    await p.getByText("No outstanding balances.").waitFor();
    await button("Overview");
    assert.equal(await dashboardProperty.inputValue(), "p0");
    assert.equal(await p.locator(".filter-bar").count(), 0);
    assert.equal(await p.getByRole("button", { name: "Export CSV" }).count(), 0);
    assert.deepEqual((await p.locator(".metric strong").allTextContents()).slice(0,3),
      ["$520.00", "$550.00", "$180.00"]);
    assert.match(await p.locator(".occupancy").innerText(), /2 of 3/);
    assert.equal(await p.locator(".move-out-row").count(), 0);
    assert.equal(await p.locator(".recent-payment").count(), 2);
    await button("Record payment");
    assert.deepEqual(await field("agreement").locator("option").evaluateAll(options =>
      options.map(o => o.value).filter(Boolean)), ["a0", "a3"]);
    await p.keyboard.press("Escape");
    await button(/^Create agreement for Maple House/);
    assert.equal(await field("room").inputValue(), "r6");
    await p.keyboard.press("Escape");
    await p.locator(".vacancy button").first().click();
    await p.getByText("Show all rooms at Maple House").waitFor();
    assert.doesNotMatch(await p.locator("article").innerText(), /Room 101/);
    await p.goBack();
    await dashboardProperty.waitFor();
    await p.locator(".metric").nth(2).click();
    assert.equal(await p.locator(".line").count(), 2);
    await p.goBack();
    await dashboardProperty.selectOption("");
    await button("Guided demo");
    await button("Start rental setup");
    assert.match(await p.locator(".practice-instructions").innerText(), /Open Properties/);
    assert.doesNotMatch(await p.locator(".practice-instructions").innerText(), /Select Add property/);
    await button("End tour");
    assert.equal(await p.locator(".practice-instructions").count(), 0);
    await button("Guided demo");
    await button("Start rental setup");
    await button("Skip to sample payment");
    await button("Show me where");
    await p.locator(".metric[data-guided]:focus").waitFor();
    await checkPointer();
    await p.locator(".metric[data-guided]").click();
    assert.match(await guide.innerText(), /Step 5 of 10 · Payments/);
    await button("Show me where");
    await checkPointer();
    assert.equal(await p.locator(".line").count(), 2);
    assert.equal(
      await p.locator("article h2").innerText(),
      "AUD\u00a00.00 · $1,170.00 outstanding",
    );
    const paymentWindow = p.locator(".filter-toggle span").filter({ hasText: /Unpaid through/ });
    assert.equal(await paymentWindow.count(), 0);
    await p.locator(".line [data-guided]").click();
    await p.locator("dialog .demo-tip").waitFor();
    assert.equal(await guide.count(), 0);
    assert.equal(await field("agreement").inputValue(), "a0");
    assert.equal(await field("amount").inputValue(), "520");
    assert.match(await field("target").inputValue(), /^a0:/);
    await button("Change");
    await field("agreement").selectOption("a1");
    assert.equal(await field("amount").inputValue(), "");
    assert.equal(await field("target").inputValue(), "auto");
    await field("kind").selectOption("Bill");
    await p.getByText("This agreement has no unpaid bills.").waitFor();
    assert.ok(await p.locator("dialog .primary").isDisabled());
    await p.keyboard.press("Escape");
    assert.equal(await guide.count(), 0);
    await p.locator(".line .icon:focus").waitFor();
    await button("Filters");
    const filter = (name) =>
      p.locator(".filters").getByRole("combobox", { name, exact: true });
    const tenantOptions = () => filter("Tenant").locator("option").allTextContents();
    await filter("Property").selectOption("p0");
    assert.deepEqual(await tenantOptions(), ["All", "Maya Chen", "Noah Kim"]);
    await filter("Tenant").selectOption("t3");
    await filter("Room").selectOption("r0");
    assert.deepEqual(await tenantOptions(), ["All", "Maya Chen"]);
    assert.equal(await filter("Tenant").inputValue(), "");
    await filter("Tenant").selectOption("t0");
    await filter("Room").selectOption("");
    assert.equal(await filter("Tenant").inputValue(), "t0");
    await filter("Room").selectOption("r0");
    await filter("Agreement").selectOption("a0");
    await filter("Property").selectOption("p1");
    assert.deepEqual(await tenantOptions(), ["All", "James Wilson", "Amelia Park"]);
    assert.equal(await filter("Tenant").inputValue(), "");
    assert.equal(await filter("Room").inputValue(), "");
    assert.equal(await filter("Agreement").inputValue(), "");
    assert.equal(await p.locator(".line").count(), 1);
    await p.goBack();
    await p.getByRole("heading", { name: "Dashboard" }).waitFor();
    await p.goForward();
    await p.getByRole("heading", { name: "Payments" }).waitFor();
    assert.equal(await p.locator(".line").count(), 1);
    await button("Dashboard");
    await button("Record payment");
    await field("agreement").selectOption("a0");
    await field("amount").fill("300");
    await button("Save");
    await p.locator(".value").filter({ hasText: "$220.00" }).first().waitFor();
    assert.match(await guide.innerText(), /Step 6 of 10 · Income/);
    await filterReport(/\$220.00 still unpaid/, 0, "$1,340.00");
    await checkReceipt("Maya Chen", "$300.00");
    await finishTour();
    await p.goBack();
    await button("Overview");
    await button("Current balances");
    await button("Filters");
    await filter("Tenant").selectOption("t0");
    await p.getByText("No prepaid rent, unallocated credit or deposits held.").waitFor();
    await p.getByText(/Room occupancy · 1 of 1/).waitFor();
    await button("Outstanding");
    await button("Filters");
    await button("Clear filters");
    await p.locator("article li button").first().click();
    await p.getByRole("heading", { name: /Unpaid charges/ }).waitFor();
    for (const [name, filename] of [[/^Outstanding balances/, "outstanding-balances.csv"], [/^Transactions/, "transactions.csv"]]) {
      await button("Export CSV");
      const download = p.waitForEvent("download");
      await p.locator("dialog[open]").getByRole("button", { name }).click();
      assert.equal((await download).suggestedFilename(), filename);
    }
    await button("Income");
    const period = p.getByRole("combobox", { name: "Period", exact: true });
    await period.selectOption({ label: "Last month" });
    assert.equal(await p.getByLabel("To", { exact: true }).count(), 0);
    await button("Filters");
    assert.equal(await period.inputValue(), "Last month");
    assert.equal(await p.getByLabel("As of", { exact: true }).count(), 0);
    assert.match(await p.locator(".filter-toggle").innerText(), /From .*Through/);
    await period.selectOption({ label: "Custom" });
    assert.equal(await p.getByLabel("As of", { exact: true }).inputValue(), await p.getByLabel("To", { exact: true }).inputValue());
    await period.selectOption({ label: "All dates" });
    await button("Dashboard");
    await p
      .locator("article")
      .filter({ hasText: "Recent payments" })
      .getByText("View all")
      .click();
    assert.equal(await p.locator(".history-row").count(), 8);
    const csv = p.waitForEvent("download");
    await button("Export CSV");
    assert.equal((await csv).suggestedFilename(), "transactions.csv");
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
    await p.locator(".line .icon").first().click();
    assert.equal(await field("kind").inputValue(), "Bill");
    assert.match(await field("target").inputValue(), /:a[03]$/);
    assert.equal(await field("amount").inputValue(), "90");
    await button("Save");
    await p.locator(".line .Paid").waitFor();
    await button("Deposits");
    await button("Deposit transaction");
    await field("agreement").selectOption("a0");
    await field("amount").fill("200");
    await button("Save");
    await p.getByText("Held $200.00", { exact: true }).waitFor();
    await button("Properties");
    const propertyFilter = p.getByRole("combobox", { name: "Property", exact: true });
    await propertyFilter.selectOption("p0");
    await button("Rent out");
    assert.equal(await field("property").inputValue(), "p0");
    assert.equal(await field("room").inputValue(), "r6");
    await p.keyboard.press("Escape");
    await button("Clear filters");
    await button("Actions for Maple House · Room 101");
    assert.equal(await p.getByRole("button", { name: "Archive room" }).count(), 0);
    await button("View payments");
    await p.getByRole("button", { name: "Payment history", pressed: true }).waitFor();
    await button("Properties");
    await button("Add property");
    await field("name").fill("Test property");
    await field("address").fill("Test address");
    await button("Save");
    await p.getByRole("heading", { name: "Test property", exact: true }).waitFor();
    await p.getByRole("button", { name: "+ Add room" }).last().click();
    await field("name").fill("Test room");
    await button("Save");
    await button("Tenants");
    const search = p.getByRole("searchbox", { name: "Search tenants" });
    await search.fill("maple house");
    await propertyFilter.selectOption("p0");
    await p.getByLabel("Tenant status").selectOption("Active");
    await button("View details for Maya Chen");
    assert.match(await p.locator("dialog").innerText(), /\$200\.00/);
    await button("Record payment");
    assert.equal(await field("agreement").inputValue(), "a0");
    await p.keyboard.press("Escape");
    await button("Clear filters");
    await button("Add tenant");
    await field("name").fill("Test tenant");
    await field("phone").fill("+1 (555) 123-4567");
    await button("Save tenant");
    await search.fill("555123");
    await p.getByLabel("Tenant status").selectOption("No agreement");
    await button("Actions for Test tenant");
    p.once("dialog", d => d.accept());
    await button("Archive tenant");
    await p.getByLabel("Tenant status").selectOption("Archived");
    await button("Actions for Test tenant");
    await button("Restore tenant");
    await button("Clear filters");
    await p.setViewportSize({ width: 320, height: 740 });
    await button("Actions for Test tenant");
    await button("Edit tenant");
    const longEmail = "long.tenant.contact.address@example.org";
    await field("email").fill(longEmail);
    await button("Save");
    await search.fill("contact.address");
    await p.getByText(longEmail, { exact: true }).waitFor();
    await check();
    await button("Test tenant");
    assert.ok(await p.locator("dialog").evaluate(el => el.scrollWidth <= el.clientWidth));
    await button("Create agreement");
    assert.equal(await field("tenant").locator("option:checked").innerText(), "Test tenant");
    await p.keyboard.press("Escape");
    await p.setViewportSize({ width: 1440, height: 900 });
    await p.locator("nav").getByText("Agreements").click();
    await button("Add agreement");
    await field("property").selectOption({ label: "Test property" });
    await field("room").selectOption({ index: 1 });
    await field("tenant").selectOption({ label: "Test tenant" });
    await field("amount").fill("520");
    assert.equal(await field("sharing").inputValue(), "");
    await field("sharing").selectOption("included");
    await field("due").fill(today);
    await button("Review");
    await button("Confirm");
    await p.getByRole("heading", { name: /Test tenant/ }).waitFor();
    await p.locator("article").filter({ hasText: "Test tenant" }).getByRole("button", { name: "Schedule" }).click();
    await p.locator(".icon").first().click();
    assert.equal(await field("amount").inputValue(), "520");
    await button("Save");
    await p.getByText("Paid", { exact: true }).first().waitFor();
    const checkColumns = async (name) => {
      await check();
      const misaligned = await p.evaluate(() => {
        const columns = new Map();
        for (const row of document.querySelectorAll(
          ".row:not(.notice), .line",
        )) {
          const key = row.className + row.children.length;
          const positions = Array.from(row.children, (cell) =>
            Math.round(cell.getBoundingClientRect().left),
          ).join(",");
          if (columns.has(key) && columns.get(key) !== positions)
            return [
              key,
              columns.get(key),
              positions,
              getComputedStyle(row).gridTemplateColumns,
            ];
          columns.set(key, positions);
        }
        return null;
      });
      assert.equal(
        misaligned,
        null,
        name + " columns at " + p.viewportSize().width,
      );
    };
    for (const name of [
      "Dashboard",
      "Properties",
      "Tenants",
      "Agreements",
      "Payments",
      "Bills",
      "Deposits",
      "Settings",
    ]) {
      await p.setViewportSize({ width: 375, height: 812 });
      await button("Menu");
      await p.locator("nav").getByRole("button", { name, exact: true }).click();
      if (name === "Payments") {
        await paymentWindow.waitFor();
        const record = await p.locator(".line .icon").first().boundingBox();
        assert.ok(record.y + record.height <= p.viewportSize().height);
      }
      await checkColumns(name);
      await p.setViewportSize({ width: 1440, height: 900 });
      await checkColumns(name);
    }

    await button("Exit demo");
    await button(/^Explore with demo data/);
    await button("Start rental setup");
    assert.equal(await p.getByRole("button", { name: "Add property", exact: true }).count(), 0);
    await p.locator("nav [data-practice]").filter({ hasText: "Properties" }).click();
    await button("Add property");
    await field("name").fill("Whole house");
    await field("address").fill("4 Main St");
    await field("layout").selectOption("whole");
    assert.match(await p.locator("dialog .demo-tip").innerText(), /create the unit automatically/);
    await button("Save");
    await p.locator("nav [data-practice]").filter({ hasText: "Tenants" }).click();
    await button("Add tenant");
    await field("name").fill("Test renter");
    await button("Save tenant");
    await p.locator("nav [data-practice]").filter({ hasText: "Agreements" }).click();
    await button("Add agreement");
    assert.equal(await field("property").locator("option:checked").innerText(), "Whole house");
    assert.equal(await field("tenant").locator("option:checked").innerText(), "Test renter");
    assert.match(await field("room").locator("option:checked").innerText(), /Whole property/);
    await field("tenant").selectOption("t0");
    await field("amount").fill("750");
    await field("sharing").selectOption("no");
    await button("Review");
    await button("Confirm");
    await checkCentered();
    assert.match(await guide.innerText(), /first rent payment of \$750.00 from Maya Chen/);
    await button("Record first payment");
    await p.keyboard.press("Escape");
    await checkCentered();
    await button("End tour");
    await button("Exit demo");
    await button(/^Explore with demo data/);
    await button("End tour");
    await button("Agreements");
    await button("Filters");
    await filter("Agreement status").selectOption("Ending soon");
    await p.getByRole("searchbox").fill("amelia");
    const actions = () => p.getByRole("button", { name: /^Actions for/ }).first().click();
    await actions();
    await button("Renew agreement");
    assert.equal(await field("amount").inputValue(), "600");
    assert.equal(await field("tenant").inputValue(), "t4");
    await button("Review");
    await button("Confirm");
    await p.locator('article [data-state="Upcoming"]').waitFor();

    await button("Payments");
    await p.getByRole("button", { name: /Overdue.*1,170/ }).click();
    assert.equal(await p.locator(".line").count(), 2);
    await p.getByLabel("Sort charges").selectOption("Highest amount");
    assert.match(await p.locator(".line").first().innerText(), /James Wilson/);
    await p.getByRole("searchbox").fill("Maya");
    await button("Record payment");
    await field("amount").fill("750");
    await button("Save");
    assert.match(await p.locator(".preview").innerText(), /520.00[\s\S]*230.00/);
    await p.keyboard.press("Escape");
    await button("Filters");
    await filter("Period").selectOption("This month");
    await button("Payment history");
    await check();

    await button("Bills");
    await actions();
    await button("Edit bill");
    await field("split").selectOption("Occupancy days");
    await button("Review");
    assert.match(await p.locator(".preview").innerText(), /30 days/);
    await button("Confirm");
    await actions();
    await button("Duplicate bill");
    await field("amount").fill("210");
    await button("Review");
    await button("Confirm");
    await p.getByText("Full bill $210.00").waitFor();
    await actions();
    await button("Cancel bill");
    await field("reason").fill("Incorrect meter reading");
    await button("Review");
    await button("Confirm");
    await button("Filters");
    await filter("Payment status").selectOption("Cancelled");
    await p.getByText(/Incorrect meter reading/).waitFor();

    await button("Deposits");
    await p.getByRole("button", { name: "Receive deposit" }).first().click();
    assert.equal(await field("amount").inputValue(), "1040");
    await button("Save");
    await button("Agreements");
    await p.getByRole("searchbox").fill("Maya");
    await actions();
    await button("End agreement");
    await field("end").fill(new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10));
    await button("Review");
    await button("Confirm");
    await button("Deposit");
    await button("Settle deposit");
    await field("deduction").fill("40");
    await field("reason").fill("Key replacement");
    await button("Review");
    assert.match(await p.locator(".preview").innerText(), /Returned.*1,000.00/);
    await button("Confirm");
    await p.getByText("Settled", { exact: true }).waitFor();
    await button("Transaction history");
    assert.equal(await p.locator(".history-row").count(), 3);
    await button("Payments");
    await button("Payment history");
    const rows = p.locator(".history-row");
    const allCount = await rows.count();
    await button("Filters");
    for (const kind of ["received", "deducted", "returned"]) {
      const label = "Deposit " + kind;
      await filter("Transaction type").selectOption({ label });
      assert.equal(await rows.count(), 1);
      assert.ok((await rows.innerText()).includes(label));
    }
    await button("Clear filters");
    assert.equal(await rows.count(), allCount);
    // Use only this test's isolated demo browser storage.
    await p.setViewportSize({ width: 375, height: 812 });
    await button("Exit demo");
    await p.getByText("Welcome to Rent Tracker").waitFor();
    await button(/^Explore with demo data/);
    await check();
    await checkCentered();
    await button("Start rental setup");
    await button("Skip to sample payment");
    assert.match(await guide.innerText(), /Step 5 of 10 · Payments/);
    await button("Show me where");
    await checkPointer();
    await p.locator(".metric[data-guided]").click();
    await check();
    await button("Show me where");
    await checkPointer();
    const target = await p.locator(".line [data-guided]").boundingBox();
    assert.ok(target.y >= 0 && target.y + target.height <= p.viewportSize().height);
    await p.locator(".line [data-guided]").click();
    await button("Save");
    await filterReport(/All rent due for this period is paid/, 1, "$0.00");
    await checkReceipt("Maya Chen", "$520.00");
    await finishTour();
    await p.goBack();
    await button("Filters");
    await button("Income");
    const cutoff = p.getByLabel("As of", { exact: true });
    await cutoff.fill("2000-01-01");
    assert.equal(await p.locator(".summary strong").first().innerText(), "$0.00");
    await button("Overview");
    await p.locator(".occupancy").waitFor();
    await button("Current balances");
    await check();
    await button("Outstanding");
    await button("Filters");
    assert.equal(await cutoff.inputValue(), "2000-01-01");
    await p.getByText("No outstanding balances.").waitFor();
    await check();
    await check();
    await button("Exit demo");
    await p.getByText("Welcome to Rent Tracker").waitFor();
    assert.equal(await p.evaluate(() => localStorage.getItem("renttracker-v1")), null);
    await check();
    await button(/^Explore with demo data/);
    await button("Start rental setup");
    const followMenu = async (page) => {
      await button("Menu");
      await p.locator("nav [data-practice]").filter({ hasText: page }).click();
      await p.getByRole("heading", { name: page, exact: true }).waitFor();
      await check();
    };
    await followMenu("Properties");
    assert.equal(await p.locator(".practice-instructions p").innerText(), "Select Add property.");
    for (const [kind, name] of [["property", "Practice house"], ["room", "Studio"], ["tenant", "Practice tenant"]]) {
      if (kind === "tenant") await followMenu("Tenants");
      if (kind === "room") {
        assert.match(await p.locator(".practice-instructions p").innerText(), /Select \+ Add room on the Practice house card/);
        await p.locator("[data-practice-room]").click();
      }
      else await button("Add " + kind);
      await p.locator("dialog .demo-tip").waitFor();
      const tip = await p.locator("dialog .demo-tip").innerText();
      assert.doesNotMatch(tip, /Select .*Add/);
      if (kind === "property") assert.match(tip, /Step 1 of 10.*Sunrise House/s);
      if (kind === "room") assert.match(tip, /Step 2 of 10.*Enter a room name/s);
      if (kind === "tenant") assert.match(tip, /Step 3 of 10.*Alex Morgan/s);
      assert.equal(await p.getByRole("button", { name: /Save and (assign room|add another)/ }).count(), 0);
      await field("name").fill(name);
      if (kind === "property") await field("address").fill("3 Main St");
      await button(kind === "tenant" ? "Save tenant" : "Save");
    }
    await followMenu("Agreements");
    await button("Add agreement");
    assert.match(await p.locator("dialog .demo-tip").innerText(), /Step 4 of 10.*preselected/s);
    assert.equal(await field("property").locator("option:checked").innerText(), "Practice house");
    assert.equal(await field("tenant").locator("option:checked").innerText(), "Practice tenant");
    assert.match(await field("room").locator("option:checked").innerText(), /Studio/);
    await field("amount").fill("900");
    await field("sharing").selectOption("yes");
    await field("Water").selectOption("Included");
    await button("Review");
    assert.match(await p.locator("dialog .demo-tip").innerText(), /Check the agreement details, then select Confirm/);
    assert.match(await p.locator(".preview").innerText(), /Included · Water/);
    await button("Confirm");
    await p.getByRole("heading", { name: "Agreements", exact: true }).waitFor();
    await checkCentered();
    assert.match(await guide.innerText(), /Step 5 of 10.*Agreement saved.*first rent payment of \$900.00 from Practice tenant/s);
    assert.ok(await guide.locator(".primary").evaluate(button => button === document.activeElement));
    await button("Record first payment");
    assert.match(await p.locator("dialog .demo-tip").innerText(), /Step 5 of 10/);
    await button("Save");
    await button("Open Income");
    assert.match(await guide.innerText(), /find payments from Practice tenant/);
    await button("Show me where");
    await button("Filters");
    await filter("Tenant").selectOption({ label: "Practice tenant" });
    assert.match(await guide.innerText(), /Rent received is \$900.00/);
    await button("Open payment history");
    await checkReceipt("Practice tenant", "$900.00");
    assert.match(await guide.innerText(), /Step 8 of 10/);
    assert.match(await guide.innerText(), /Maya Chen, a sample tenant/);
    await button("Show me where");
    await p.locator(".metric[data-guided]").click();
    await button("Show me where");
    await p.locator(".line [data-guided]").click();
    await button("Save");
    await finishTour();
    await check();
    await button("Exit demo");
    await button(/^Set up my properties/);
    assert.equal(await p.getByRole("button", { name: "Get started" }).count(), 0);
    await button("Add property");
    await field("name").fill("Vacant house");
    await field("address").fill("2 Main St");
    await button("Save");
    await button("+ Add room");
    await field("name").fill("Left");
    await button("Save and add another");
    await field("name").fill(" left ");
    await button("Save");
    await p.getByRole("alert").filter({ hasText: "already has a room" }).waitFor();
    await field("name").fill("Right");
    await button("Save");
    await p.getByText("Right", { exact: true }).waitFor();
    await p.reload();
    const vacancies = p.locator('article [data-status="Vacant"]');
    await vacancies.first().waitFor();
    assert.equal(await vacancies.count(), 2);
    await button("Collapse Vacant house");
    assert.equal(await vacancies.count(), 0);
    await button("Expand Vacant house");
    await p.getByRole("searchbox").fill("right");
    await button("Rent out");
    assert.equal(await field("tenant").inputValue(), "new");
    await field("name").fill("New tenant");
    assert.equal(await field("room").locator("option:checked").innerText(), "Right");
    await p.keyboard.press("Escape");
    assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem("renttracker-v1")).data.tenants.length), 0);
    await button("Clear filters");
    await button("Actions for Vacant house · Left");
    p.once("dialog", d => d.accept());
    await button("Archive room");
    await p.locator('article [data-status="Vacant"]').first().waitFor();
    const status = p.getByRole("combobox", { name: "Room status" });
    await status.selectOption("Archived");
    await button("Actions for Vacant house · Left");
    await button("Restore room");
    await button("Clear filters");
    assert.equal(await vacancies.count(), 2);
    await button("Menu");
    await button("Settings");
    p.once("dialog", (d) => d.accept());
    await button("Clear demo records");
    await button(/^Set up my first rental/);
    await button("Add property");
    await field("name").fill("Entire rental");
    await field("address").fill("1 First St");
    await field("layout").selectOption("whole");
    await button("Save");
    assert.equal(await p.locator(".setup-steps svg").count(), 2);
    assert.match(await p.locator('.setup-steps [aria-current="step"]').innerText(), /Tenant/);
    await button("Menu");
    await button("Settings");
    p.once("dialog", d => d.accept());
    await button("Clear demo records");
    await button(/^Set up my first rental/);
    await button("Menu");
    await p.keyboard.press("Escape");
    await button("Add property");
    await field("name").fill("First rental");
    await field("address").fill("1 Main St");
    await button("Save");
    await button("Add room");
    assert.ok(await field("property").inputValue());
    await field("name").fill("Unit 1");
    await button("Save");
    await button("Add tenant");
    await field("name").fill("New tenant");
    await button("Save");
    await button("Add agreement");
    for (const k of ["property", "room", "tenant"])
      assert.ok(await field(k).inputValue());
    assert.equal(await field("due").inputValue(), today);
    await field("amount").fill("800");
    await field("sharing").selectOption("no");
    await button("Review");
    assert.match(await p.locator(".preview").innerText(), /No shared bills/);
    await button("Edit");
    assert.equal(await field("amount").inputValue(), "800");
    await button("Review");
    await button("Confirm");
    await button("Deposit");
    await p.getByText("No deposit required", { exact: true }).waitFor();
    assert.equal(await p.getByRole("button", { name: "View history" }).count(), 0);
    await p.goBack();
    await button("Schedule");
    await p.locator(".line .icon").nth(1).click();
    const futureTarget = await field("target").inputValue();
    await button("Save");
    await p.locator(".line").nth(1).locator(".Paid").waitFor();
    await p.reload();
    await p.getByRole("heading", { name: "Payments" }).waitFor();
    await p.locator(".line").nth(1).locator(".Paid").waitFor();
    assert.ok(await p.locator(".line").first().locator(".icon").isVisible());
    assert.equal(
      await p.evaluate(
        () =>
          JSON.parse(localStorage.getItem("renttracker-v1")).data.entries[0]
            .target,
      ),
      futureTarget,
    );
    await button("Payment history");
    await p.locator("summary").click();
    await button("Void transaction");
    await field("reason").fill("Test correction");
    await p.locator("dialog .primary").click();
    await p.getByText("Voided", { exact: true }).waitFor();
    await button("Charges");
    assert.equal(await p.locator(".Paid").count(), 0);
    await button("Menu");
    await button("Settings");
    p.once("dialog", d => d.accept());
    await button("Clear demo records");
    await button("Menu");
    await button("Tenants");
    await button("Add tenant");
    await field("name").fill("Robin");
    await button("Save and assign room");
    await field("name").fill("Villa");
    await field("address").fill("12 Hill Road");
    await field("layout").selectOption("whole");
    await button("Save");
    assert.equal(await field("tenant").locator("option:checked").innerText(), "Robin");
    assert.equal(await field("room").locator("option:checked").innerText(), "Whole property");
    await field("amount").fill("700");
    await field("deposit").fill("400");
    await field("sharing").selectOption("included");
    await button("Review");
    assert.match(await p.locator(".preview").innerText(), /All included in rent/);
    assert.doesNotMatch(await p.locator(".preview").innerText(), /Electricity/);
    assert.equal(await p.locator(".preview details").evaluate(el => el.open), false);
    await p.locator(".preview summary").click();
    assert.match(await p.locator(".preview details").innerText(), /Due /);
    await button("Confirm");
    await check();
    await button("Record deposit");
    assert.equal(await field("amount").inputValue(), "400");
    await button("Save");
    await button("Record first payment");
    assert.equal(await field("amount").inputValue(), "700");
    await button("Save");
    await button("Done");
    await button("Menu");
    await button("Properties");
    await button("+ Add room");
    await field("name").fill("Annex");
    await button("Save");
    await button("Rent out");
    await field("tenant").selectOption("new");
    await field("name").fill("Taylor");
    assert.equal(await field("room").locator("option:checked").innerText(), "Annex");
    assert.equal(await field("room").locator("option:disabled").filter({hasText: "Whole property"}).count(), 1);
    await field("amount").fill("350");
    await field("sharing").selectOption("no");
    await button("Review");
    await button("Edit");
    assert.equal(await field("name").inputValue(), "Taylor");
    await button("Review");
    await button("Confirm");
    await p.getByRole("heading", { name: /Taylor/ }).waitFor();
    const portfolio = await p.evaluate(() => JSON.parse(localStorage.getItem("renttracker-v1")).data);
    assert.equal(portfolio.tenants.length, 2);
    assert.equal(portfolio.agreements[1].tenant, portfolio.tenants[1].id);
    assert.deepEqual(portfolio.entries.map(e => e.amount), [40000, 70000]);
    assert.deepEqual(errors, []);
    console.log("Browser workflows passed");
  } finally {
    await browser.close();
  }
}
run();
