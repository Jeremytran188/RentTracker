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
  // Everything except the next step on an expense is in its menu.
  const choose = async (title, name) => {
    await button("Actions for " + title);
    await button(name, page.locator(":popover-open"));
  };
  const nav = name => button(name, page.locator("nav"));
  const dialog = page.locator("dialog[open]").first();
  const field = name => dialog.locator('[name="' + name + '"]');
  // Everyone who can pay an expense. Whoever is ticked pays, and typed shares have their own box.
  const people = dialog.locator("fieldset > div");
  const person = name => people.filter({ hasText: name });
  const tick = name => person(name).locator("input[type=checkbox]");
  const part = name => person(name).locator("input[data-amount]");
  const payersListed = async () => (await people.allInnerTexts()).map(text => text.match(/^\w+/)[0]);
  const ticked = () => people.locator("input[type=checkbox]").evaluateAll(boxes => boxes.map(box => box.checked));
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem("renttracker-v1")).data);
  const dismissOutside = async () => {
    await dialog.locator("h2").first().click();
    assert.equal(await page.locator("dialog[open]").count(), 1);
    await page.mouse.click(5, 5);
    await page.locator("dialog[open]").waitFor({ state: "hidden" });
  };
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
    await dismissOutside();
    assert.equal((await stored()).expenses?.length || 0, 0);
    await button("Actions for Oak");
    await button("Add expense");
    await field("title").fill("Roof waterproofing");
    await field("amount").fill("900000");
    // The landlord pays their own costs, so there is no status to choose.
    assert.equal(await field("paid").count(), 0);
    await field("date").waitFor();
    await button("Save", dialog);
    const [cost] = (await stored()).expenses;
    assert.equal(cost.tenant, "");
    assert.equal(cost.room, "");
    assert.equal(cost.amount, 900000);
    assert.equal(cost.paid, cost.incurred);
    await nav("Expenses");
    const only = await page.locator("article > div").filter({ hasText: "Roof waterproofing" }).last().innerText();
    assert.match(only, /^Roof waterproofing\s+Total\s+VND\s900,000\s/);
    assert.doesNotMatch(only, /Paid|Unpaid/);
    // The payment date is the only date.
    assert.equal(only.match(/\b20\d\d\b/g).length, 1);
    await page.setViewportSize({ width: 375, height: 740 });
    await fit();
    await page.setViewportSize({ width: 1366, height: 900 });
    // Nobody is renting yet, so there is no way to add a request.
    const adding = page.getByRole("button", { name: "Add request", exact: true });
    await nav("Requests");
    await page.getByText(/only for tenants who are renting now/).waitFor();
    assert.equal(await adding.count(), 0);
    await nav("Properties");
    for (const name of ["Oak", "Oak · 101"]) {
      await button("Actions for " + name);
      await page.getByRole("button", { name: "Add expense", exact: true }).waitFor();
      assert.equal(await adding.count(), 0);
      await page.keyboard.press("Escape");
    }
    await button("Rent out");
    await field("tenant").selectOption("t");
    await field("amount").fill("5000000");
    await field("sharing").selectOption("no");
    await button("Review", dialog);
    await button("Confirm", dialog);
    await page.locator("dialog[open]").waitFor({ state: "hidden" });
    await nav("Properties");
    await button("Actions for Oak · 101");
    await button("Add request");
    await dismissOutside();
    assert.equal((await stored()).requests?.length || 0, 0);
    // With no requests yet, the page points at the button that adds one.
    const highlighted = page.locator("main button[data-tip]");
    await nav("Requests");
    await page.getByText("Select Add request to record a repair or other work for a tenant.").waitFor();
    assert.deepEqual(await highlighted.allInnerTexts(), ["Add request"]);
    await page.setViewportSize({ width: 360, height: 740 });
    await fit();
    await page.setViewportSize({ width: 1366, height: 900 });
    await nav("Properties");
    assert.equal(await highlighted.count(), 0);
    await button("Actions for Oak · 101");
    await button("Add request");
    const { agreements } = await stored();
    // Closing the form didn't add a request, so this is still the first one and the form goes step by step.
    const fields = () => dialog.locator("form [name]").evaluateAll(all => all.map(el => el.name));
    const steps = [["title", "agreement", "category"], ["priority", "date", "due", "assignee"], ["description"]];
    const onStep = async n => {
      await dialog.locator('[aria-current="step"]').getByText(["Request", "Details", "Notes and photos"][n]).waitFor();
      assert.deepEqual(await fields(), steps[n]);
    };
    await onStep(0);
    // The highlight is on what's missing, then on the button.
    const prompted = dialog.locator("[data-prompt] :is(input, select), button[data-practice]");
    assert.deepEqual(await prompted.evaluateAll(all => all.map(el => el.name)), ["title"]);
    // A step can't be left while it's incomplete, and nothing is saved on the way.
    await button("Continue", dialog);
    await onStep(0);
    await field("title").fill("Desk");
    assert.deepEqual(await prompted.allInnerTexts(), ["Continue"]);
    // Only the first half of a double click counts, so it never skips a step.
    await dialog.getByRole("button", { name: "Continue", exact: true }).dblclick();
    await onStep(1);
    await field("date").fill("2026-01-05");
    await button("Continue", dialog);
    await onStep(2);
    // The tip has the focus, so a screen reader reads it and Tab continues with this step.
    assert.match(await page.evaluate(() => document.activeElement.innerText), /^Notes and photos are optional/);
    assert.equal(await dialog.getByRole("button", { name: "Continue", exact: true }).count(), 0);
    await field("description").fill("Oak top");
    await page.setViewportSize({ width: 360, height: 740 });
    await fit();
    await page.setViewportSize({ width: 1366, height: 900 });
    await button("Back", dialog);
    assert.equal(await field("date").inputValue(), "2026-01-05");
    assert.equal((await stored()).requests?.length || 0, 0);
    // The whole form keeps what was entered so far.
    await button("Show all fields", dialog);
    assert.deepEqual(await fields(), ["title", "agreement", "category", "priority", "date", "due", "assignee", "description"]);
    assert.deepEqual([await field("title").inputValue(), await field("description").inputValue()], ["Desk", "Oak top"]);
    assert.equal(await dialog.getByRole("button", { name: "Back", exact: true }).count(), 0);
    await page.keyboard.press("Escape");
    await page.locator("dialog[open]").waitFor({ state: "hidden" });
    await button("Actions for Oak · 101");
    await button("Add request");
    await onStep(0);
    assert.equal(await field("agreement").inputValue(), agreements[0].id);
    for (const name of ["property", "status", "stage", "conditional", "contact", "estimate", "responsibility"]) assert.equal(await field(name).count(), 0);
    await field("title").fill("Desk");
    await field("category").selectOption("Purchase");
    assert.equal(await field("note").count(), 0);
    await button("Continue", dialog);
    // It happened today unless the landlord says otherwise, and never in the future.
    const today = new Date().toLocaleDateString("sv-SE");
    assert.deepEqual([await field("date").inputValue(), await field("date").getAttribute("max")], [today, today]);
    await dialog.getByLabel("Request date", { exact: true }).fill("2026-01-04");
    await button("Continue", dialog);
    await dialog.getByLabel("Add note", { exact: true }).fill("Before the weekend");
    await button("Save", dialog);
    await page.locator("dialog[open]").waitFor({ state: "hidden" });
    const [desk] = (await stored()).requests;
    // Afterwards the request opens with its next buttons pointed out, one at a time.
    await page.getByRole("heading", { name: "Requests", exact: true }).waitFor();
    assert.deepEqual(await highlighted.allInnerTexts(), ["Add cost"]);
    const focused = () => page.evaluate(() => document.activeElement.innerText.trim());
    assert.equal(await focused(), "Add cost");
    await page.setViewportSize({ width: 360, height: 740 });
    await fit();
    await page.setViewportSize({ width: 1366, height: 900 });
    // Selecting the button counts as finding it, even if the form is closed again.
    await highlighted.click();
    await dialog.getByRole("heading", { name: "Add cost" }).waitFor();
    await page.keyboard.press("Escape");
    await page.getByText("When the work is finished, select Mark as done. You can reopen the request later.").waitFor();
    assert.deepEqual(await highlighted.allInnerTexts(), ["Mark as done"]);
    assert.equal(await focused(), "Mark as done");
    await button("Got it");
    assert.equal(await highlighted.count(), 0);
    assert.equal((await stored()).requests[0].status, "New");
    // The guide is only for the first request.
    await nav("Properties");
    await button("Actions for Oak · 101");
    await button("Add request");
    await field("description").waitFor();
    assert.equal(await dialog.locator('[aria-current="step"]').count(), 0);
    await page.keyboard.press("Escape");
    await page.locator("dialog[open]").waitFor({ state: "hidden" });
    assert.deepEqual([desk.description, desk.date], ["Before the weekend", "2026-01-04"]);
    assert.deepEqual([desk.agreement, desk.tenant, desk.room, desk.property], [agreements[0].id, "t", "r", "p"]);
    await nav("Requests");
    // Only what was filled in shows, so a new request has no costs, history or empty details. A bare number is called a room.
    await page.getByText(/^Oak · Room 101 · Sam$/).waitFor();
    await page.getByText(/^Purchase · Requested Jan 4, 2026$/).waitFor();
    const costs = page.getByRole("region", { name: "Costs", exact: true });
    const expand = (title = /^Sam |^Paid by|^Landlord |^Water pump$/) => costs.getByRole("button", { name: title }).first().click();
    assert.equal(await costs.count(), 0);
    assert.equal(await page.locator("article details").count(), 0);
    // The button names the room whose list gets the item.
    await button("Add to Room 101 inventory");
    await button("Save", dialog);
    assert.equal((await stored()).agreements[0].inventory[0].name, "Desk");
    await button("Add cost");
    await dialog.getByRole("heading", { name: "Add cost" }).waitFor();
    // The request already says when it happened.
    assert.equal(await field("incurred").count(), 0);
    await field("amount").fill("500000");
    // Ticking people is the only way to say who pays. The landlord does to start with.
    assert.deepEqual([await field("responsibility").count(), await field("agreement").count()], [0, 0]);
    assert.deepEqual([await payersListed(), await ticked()], [["Landlord", "Sam"], [true, false]]);
    await tick("Sam").check();
    for (const name of ["Landlord", "Sam"]) assert.match(await person(name).innerText(), /VND\s250,000$/);
    await field("split").selectOption("Manual");
    await part("Sam").fill("150000");
    assert.match(await person("Landlord").innerText(), /VND\s350,000$/);
    assert.equal(await field("paid").count(), 0);
    await dialog.getByLabel("Landlord payment date").waitFor();
    // A tenant who pays the supplier has already paid, so there is only a date to enter.
    await tick("Landlord").uncheck();
    await field("direct").check();
    assert.equal(await field("paid").count(), 0);
    await dialog.getByLabel("Payment date", { exact: true }).waitFor();
    await tick("Landlord").check();
    assert.equal(await field("direct").count(), 0);
    await dialog.getByLabel("Landlord payment date").waitFor();
    // Saving bills the tenant's share, with no separate step.
    await dialog.getByText("Saving also adds the tenant’s share to Bills. It stays unpaid until you record their payment there.").waitFor();
    await field("billDue").fill("2030-01-15");
    await button("Save", dialog);
    await page.getByText("Tenant bill added").waitFor();
    const { bills } = await stored();
    assert.deepEqual(bills.map(b => [b.label, b.amount, b.due]), [["Desk", 150000, "2030-01-15"]]);
    // One cost with the request's own name doesn't repeat it. The tenant's payment can be recorded without leaving.
    assert.match(await costs.innerText(), /^Sam owes VND\s150,000 · Due Jan 15, 2030\s+VND\s500,000\s+Record payment$/);
    const settle = page.getByRole("button", { name: "Record payment · Sam · Desk", exact: true });
    await settle.click();
    assert.equal((await field("amount").inputValue()).replace(/\D/g, ""), "150000");
    await page.keyboard.press("Escape");
    await page.locator("dialog[open]").waitFor({ state: "hidden" });
    await expand();
    assert.equal(await page.getByRole("button", { name: "Create tenant bill" }).count(), 0);
    await button("View tenant’s bill");
    await page.getByText("Expense reimbursement").waitFor();
    // Recording the tenant's payment on the bill is what marks their share as paid.
    const unpaid = await page.evaluate(() => localStorage.getItem("renttracker-v1"));
    await page.locator(".line .icon").first().click();
    await button("Save", dialog);
    await page.locator("dialog[open]").waitFor({ state: "hidden" });
    await nav("Requests");
    assert.match(await costs.innerText(), /^Sam paid VND\s150,000\s+VND\s500,000$/);
    await page.evaluate(saved => localStorage.setItem("renttracker-v1", saved), unpaid);
    await page.reload();
    await expand();
    await button("View tenant’s bill");
    // Cancelling the bill leaves the share waiting, and it can still be billed by hand.
    await button("Actions for Desk · Oak");
    await button("Cancel bill");
    await field("reason").fill("Wrong date");
    await button("Review", dialog);
    await button("Confirm", dialog);
    await page.locator("dialog[open]").waitFor({ state: "hidden" });
    await nav("Requests");
    // One cost needs no total.
    assert.match(await costs.innerText(), /^Sam owes VND\s150,000\s+VND\s500,000\s+Create tenant bill$/);
    // Undo reverses it straight away. Reopen does the same later, once the message has gone.
    for (const back of ["Undo", "Reopen"]) {
      await button("Mark as done");
      await page.getByText("Request marked as done").waitFor();
      assert.equal((await stored()).requests[0].status, "Completed");
      assert.equal(await page.getByRole("button", { name: "Mark as done" }).count(), 0);
      if (back === "Reopen") await page.reload();
      await button(back);
      await page.getByText("Request reopened").waitFor();
      assert.equal((await stored()).requests[0].status, "New");
    }
    await button("Mark as done");
    await page.getByText("Request marked as done").waitFor();
    await page.reload();
    await costs.getByText(/VND\s500,000/).waitFor();
    await nav("Dashboard");
    await page.getByRole("button", { name: /To bill tenant\s*1/ }).click();
    assert.equal(await page.getByLabel("Payment status").inputValue(), "To bill tenant");
    assert.equal(await page.getByRole("button", { name: /^Actions for / }).count(), 1);
    // Nobody has been billed yet, which the badge says.
    await page.locator("article strong + span").getByText("To bill tenant", { exact: true }).waitFor();
    await button("Create tenant bill");
    await button("Confirm", dialog);
    await page.getByRole("heading", { name: "Expenses (0)" }).waitFor();
    await button("Clear filters");
    // The landlord has paid in full, so the tenant's share is the main amount and the total comes second.
    const billed = page.locator("article > div").filter({ hasText: /^Desk/ }).last();
    assert.match(await billed.innerText(), /^Desk\s+Due today\s+Sam owes\s+VND\s150,000\s+Total VND\s500,000\s+[^\n]*Purchase[^\n]* · Landlord paid [^\n]*\d\s+Record payment$/);
    // Their payment can be recorded from here, with what they still owe filled in. Then the total is the main amount.
    const owed = await page.evaluate(() => localStorage.getItem("renttracker-v1"));
    const pay = billed.getByRole("button", { name: "Record payment · Sam · Desk", exact: true });
    await pay.click();
    assert.equal((await field("amount").inputValue()).replace(/\D/g, ""), "150000");
    await field("amount").fill("50000");
    await button("Save", dialog);
    await page.locator("dialog[open]").waitFor({ state: "hidden" });
    assert.match(await billed.innerText(), /^Desk\s+Due today\s+Sam owes\s+VND\s100,000\s+Total VND\s500,000\s[\s\S]*Sam owes VND\s100,000 of VND\s150,000\s+Record payment$/);
    await pay.click();
    assert.equal((await field("amount").inputValue()).replace(/\D/g, ""), "100000");
    await button("Save", dialog);
    await page.locator("dialog[open]").waitFor({ state: "hidden" });
    assert.match(await billed.innerText(), /^Desk\s+Total\s+VND\s500,000\s[\s\S]*Sam paid VND\s150,000$/);
    await page.evaluate(saved => localStorage.setItem("renttracker-v1", saved), owed);
    await page.reload();
    // A billed cost can be edited. The form says what happens to its bill, which keeps its due date.
    const active = async () => (await stored()).bills.filter(b => !b.cancelled).map(b => [b.id, b.amount, b.due]);
    const [[billId, , billDue]] = await active();
    for (const share of ["120000", "150000"]) {
      await choose("Desk", "Edit expense");
      assert.equal(await field("billDue").inputValue(), billDue);
      await tick("Sam").uncheck();
      await dialog.getByText("This cost is already on a bill. Saving cancels that bill.").waitFor();
      await tick("Sam").check();
      await dialog.getByText("This cost is already on a bill. Saving updates that bill too.").waitFor();
      await part("Sam").fill(share);
      await button("Save", dialog);
      await page.locator("dialog[open]").waitFor({ state: "hidden" });
      assert.deepEqual(await active(), [[billId, Number(share), billDue]]);
    }
    // Without a request, the tenant has no name until an agreement is chosen. The share typed for them stays either way.
    const before = await page.evaluate(() => localStorage.getItem("renttracker-v1"));
    const paint = async () => {
      const { expenses, bills } = await stored();
      const e = expenses.find(e => e.title === "Paint");
      return [e.responsibility, e.share, e.agreement, bills.filter(b => b.expense === e.id).length];
    };
    const saved = async () => {
      await button("Save", dialog);
      await page.locator("dialog[open]").waitFor({ state: "hidden" });
    };
    await button("Add expense");
    await field("title").fill("Paint");
    await field("amount").fill("80000");
    assert.deepEqual([await payersListed(), await ticked(), await field("agreement").count()], [["Landlord", "Tenant"], [true, false], 0]);
    await tick("Tenant").check();
    await dialog.getByText("Choose an agreement to bill the tenant.").waitFor();
    await field("split").selectOption("Manual");
    await part("Tenant").fill("30000");
    await saved();
    assert.deepEqual(await paint(), ["Shared", 30000, "", 0]);
    await choose("Paint", "Edit expense");
    await field("supplier").fill("Paint Co");
    await saved();
    assert.deepEqual(await paint(), ["Shared", 30000, "", 0]);
    await choose("Paint", "Edit expense");
    await field("agreement").selectOption(agreements[0].id);
    assert.equal((await part("Sam").inputValue()).replace(/\D/g, ""), "30000");
    await field("billDue").waitFor();
    await saved();
    assert.deepEqual(await paint(), ["Shared", 30000, agreements[0].id, 1]);
    // Somebody has to pay.
    await choose("Paint", "Edit expense");
    for (const name of ["Landlord", "Sam"]) await tick(name).uncheck();
    await button("Save", dialog);
    await dialog.locator("footer").getByText("Tick at least one person under Split between.").waitFor();
    await button("Cancel", dialog);
    await page.evaluate(data => localStorage.setItem("renttracker-v1", data), before);
    await page.reload();
    // A billed cost can't be voided yet, and that is clear before entering a reason.
    await choose("Desk", "Void expense");
    await dialog.getByText("Cancel the linked bill before voiding this expense.").waitFor();
    assert.equal(await field("reason").count(), 0);
    await button("View bill", dialog);
    await page.getByText("Expense reimbursement").waitFor();
    assert.equal(await page.locator("dialog[open]").count(), 0);
    await nav("Expenses");
    // A link to one record says so, and offers the rest.
    await choose("Desk", "View request");
    await page.getByText("Showing one request").waitFor();
    assert.equal(await page.getByLabel("Status").count(), 0);
    await button("View all");
    await page.getByLabel("Status").waitFor();
    await expand();
    assert.equal(await page.getByRole("button", { name: "View request" }).count(), 0);
    assert.equal((await stored()).bills.at(-1).amount, 150000);
    await button("View tenant’s bill");
    await page.getByText("Expense reimbursement").waitFor();
    await nav("Dashboard");
    await button("Income & expenses");
    const flow = page.getByRole("row").filter({ hasText: "Oak" });
    assert.match(await flow.innerText(), /VND\s1,400,000\s+VND\s0\s+-VND\s1,400,000/);
    await button("View expenses");
    await page.locator("article").last().getByText("Paid by landlord").waitFor();
    assert.equal(await page.getByLabel("Payment status").inputValue(), "Paid by landlord");
    // The desk is still listed, because the landlord paid for it before the tenant reimburses.
    assert.equal(await page.getByRole("button", { name: /^Actions for / }).count(), 2);
    await button("Clear filters");
    // Link an expense recorded on its own to a request, then unlink it.
    await button("Add expense");
    await field("title").fill("Desk delivery");
    await field("amount").fill("60000");
    await field("request").selectOption({ label: "Desk · Oak · 101 · Completed" });
    assert.equal(await field("room").inputValue(), "r");
    // The list names the request's tenant, so there is no agreement to choose.
    assert.deepEqual([await payersListed(), await field("agreement").count()], [["Landlord", "Sam"], 0]);
    assert.ok(await field("room").isDisabled());
    assert.equal(await field("repeat").count(), 0);
    await button("Save", dialog);
    const delivery = page.locator("article > div").filter({ hasText: "Desk delivery" }).last();
    // The request's timeline shows what changed on its costs, so a linked cost has no list of its own.
    await choose("Desk delivery", "Edit expense");
    await field("amount").fill("70000");
    await button("Save", dialog);
    await delivery.getByText(/VND\s70,000/).waitFor();
    assert.equal(await delivery.getByText(/Change history/).count(), 0);
    // A request with another name is part of the details, because the button doesn't name it.
    await delivery.getByText(/Request: Desk/).waitFor();
    await choose("Desk delivery", "View request");
    await page.getByText("Showing one request").waitFor();
    const timeline = page.locator("article details").filter({ has: page.getByText(/^History \(\d+\)$/) });
    assert.equal(await timeline.count(), 1);
    // With two costs, each one has its name and who pays it.
    assert.match(await costs.innerText(), /^Desk\s+Sam owes VND\s150,000 · Due today\s+VND\s500,000\s+Record payment\s+Desk delivery\s+Paid by landlord\s+VND\s70,000\s+Total\s+VND\s570,000$/);
    await timeline.locator("summary").click();
    assert.match(await timeline.innerText(),
      /You\s+Expense updated · Desk delivery · VND\s70,000\s+Amount: VND\s60,000 → VND\s70,000[\s\S]*Expense added · Desk delivery[\s\S]*Billed to tenant/);
    await nav("Expenses");
    // One that was only created has nothing to show yet.
    const unlinked = page.locator("article > div").filter({ hasText: "Roof waterproofing" }).last();
    await unlinked.waitFor();
    assert.equal(await unlinked.getByText(/Change history/).count(), 0);
    await choose("Desk delivery", "Edit expense");
    await field("request").selectOption("");
    assert.ok(await field("room").isEnabled());
    await button("Save", dialog);
    assert.equal((await stored()).expenses.find(e => e.title === "Desk delivery").request, "");
    assert.equal((await stored()).requests[0].timeline.at(-1).action, "Expense unlinked");
    await delivery.getByText("Change history (3)").click();
    assert.match(await delivery.innerText(), /Request: Desk → —/);
    await choose("Desk delivery", "Void expense");
    await field("reason").fill("Test");
    await button("Void expense", dialog);
    // Edit, then void. Both stay in the history and the total drops.
    const totals = page.locator("article").last();
    assert.doesNotMatch(await totals.innerText(), /Unpaid invoices/);
    const roof = page.locator("article > div").filter({ hasText: "Roof waterproofing" }).last();
    await choose("Roof waterproofing", "Edit expense");
    await field("amount").fill("800000");
    await field("repeat").selectOption("Monthly");
    await button("Save", dialog);
    await roof.getByText("Change history (2)").click();
    assert.match(await totals.innerText(), /Paid by landlord\s+VND\s1,300,000\s+Tenants owe\s+VND\s150,000/);
    assert.match(await roof.innerText(), /Amount: VND\s900,000 → VND\s800,000/);
    await choose("Roof waterproofing", "Void expense");
    await field("reason").fill("Duplicate");
    await button("Void expense", dialog);
    await roof.getByText("Voided", { exact: true }).first().waitFor();
    assert.match(await totals.innerText(), /^Expenses \(1\)\s+2 voided[\s\S]*Paid by landlord\s+VND\s500,000\s+Tenants owe\s+VND\s150,000/);
    // Its amount is crossed out, and its history has no line above it that would set it apart from the expense.
    assert.match(await roof.innerText(), /\b20\d\d\b[^\n]*\s+Landlord pays\s+Voided [^\n]+ · Duplicate/);
    const amountLine = row => row.locator("strong").nth(1).evaluate(e => getComputedStyle(e).textDecorationLine);
    assert.equal(await amountLine(roof), "line-through");
    assert.equal(await amountLine(page.locator("article > div").filter({ hasText: "Edit expense" }).last()), "none");
    assert.equal(await roof.locator("details").evaluate(d => getComputedStyle(d).borderTopWidth), "0px");
    const { expenses } = await stored();
    assert.equal(expenses.find(e => e.title === "Roof waterproofing").voided, "Duplicate");
    await nav("Settings");
    const activity = page.getByText(/Voided · Expense · Roof waterproofing/);
    assert.ok(await activity.isHidden());
    await page.locator("summary").filter({ hasText: "Activity history" }).click();
    await activity.waitFor();
    await nav("Requests");
    await page.setViewportSize({ width: 375, height: 740 });
    await fit();
    await button("Edit request");
    assert.ok(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth));
    await field("priority").selectOption("Urgent");
    await field("assignee").fill("Kim");
    await button("Save", dialog);
    await page.locator("dialog[open]").waitFor({ state: "hidden" });
    const edits = page.locator("article details").filter({ has: page.getByText(/^History \(\d+\)$/) }).first();
    if (!await edits.evaluate(d => d.open)) await edits.locator("summary").click();
    assert.match(await edits.innerText(), /Edited\s+Priority: \w+ → Urgent\s+Assigned to: — → Kim/);
    await fit();
    // Costs saved as unpaid before the landlord's part always counted as paid still say so. Voided ones stay out of the total.
    await page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem("renttracker-v1"));
      const [desk] = saved.data.requests;
      const cost = saved.data.expenses.find(e => e.request === desk.id);
      const add = (title, amount, more) => saved.data.expenses.push({ ...cost, id: title, title, amount, share: 0,
        responsibility: "Landlord", paid: "", due: "", history: [], ...more });
      add("Late", 1000, { due: "2020-01-01" });
      add("Later", 2000, { due: "2090-01-01" });
      add("Mistake", 4000, { voided: "Typo", voidDate: "2020-01-01" });
      localStorage.setItem("renttracker-v1", JSON.stringify(saved));
    });
    await page.reload();
    await costs.getByText("Mistake").waitFor();
    const listed = await costs.innerText();
    for (const line of [/Late\s+Landlord hasn’t paid yet · [\d,]+ days late/, /Later\s+Landlord hasn’t paid yet · Due \S+/,
      /Mistake\s+Landlord pays · Voided/, /Total\s+VND\s503,000$/]) assert.match(listed, line);
    // The work is finished and had no due date, but the late payment keeps the request under Overdue, here and on Dashboard.
    await page.getByRole("button", { name: /^Overdue\s*1$/ }).click();
    await costs.getByText("Mistake").waitFor();
    await button("Clear filters");
    await button("Menu");
    await nav("Dashboard");
    await page.getByRole("button", { name: /^Overdue requests\s*1$/ }).click();
    await costs.getByText("Mistake").waitFor();
    assert.equal(await page.getByLabel("Status").inputValue(), "Overdue");
    await button("Clear filters");
    await fit();
    // The next card slides under the pointer, so a double click must not finish that one too.
    await page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem("renttracker-v1"));
      const [desk] = saved.data.requests;
      saved.data.requests.push(...["One", "Two"].map(id => ({ ...desk, id, title: id, status: "New" })));
      localStorage.setItem("renttracker-v1", JSON.stringify(saved));
    });
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.reload();
    await page.getByRole("button", { name: "Mark as done" }).first().dblclick();
    await page.getByText("Request marked as done").waitFor();
    assert.deepEqual((await stored()).requests.map(r => r.status).sort(), ["Completed", "Completed", "New"]);
    // Each choice reorders the open requests. Finished ones stay below, latest first.
    await page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem("renttracker-v1"));
      const [desk] = saved.data.requests;
      const day = n => new Date(2026, 0, n, 23, 30).getTime();
      const request = (title, created, more) => ({ ...desk, id: title, title, created, due: "", priority: "Normal", status: "New",
        timeline: [{ at: created, status: "New", action: "Created" }], ...more });
      const done = (title, at, due) => request(title, day(1), { due, status: "Completed",
        timeline: [{ at: day(1), status: "New", action: "Created" }, { at, status: "Completed", action: "Marked as done" }] });
      saved.data.requests = [done("Done first", day(8), "2026-01-02"), done("Done last", day(9), "2026-01-03"),
        request("Dated", day(2), { due: "2020-01-01", priority: "Low",
          timeline: [{ at: day(2), status: "New", action: "Edited", changes: [["due", "", "2020-01-01"]] }] }), request("Urgent leak", day(3), { priority: "Urgent" }),
        request("From tenant", day(4))];
      localStorage.setItem("renttracker-v1", JSON.stringify(saved));
    });
    await page.reload();
    const sort = page.getByRole("combobox", { name: "Sort by", exact: true });
    const order = async expected => assert.deepEqual(await page.locator("article h2").allInnerTexts(), expected);
    const finished = ["Done last", "Done first"];
    await sort.waitFor();
    assert.deepEqual(await sort.locator("option").allInnerTexts(), ["Due date", "Priority", "Newest first"]);
    await order(["Dated", "Urgent leak", "From tenant", ...finished]);
    await sort.selectOption("Priority");
    await order(["Urgent leak", "From tenant", "Dated", ...finished]);
    await sort.selectOption("Newest");
    await order(["From tenant", "Urgent leak", "Dated", ...finished]);
    // The local day, even late in the evening.
    await page.locator("article").filter({ hasText: "From tenant" }).getByText(/ · Requested Jan 4, 2026$/).waitFor();
    // Filters and the order are separate, so clearing one keeps the other.
    await page.getByLabel("Status").selectOption("Completed");
    await order(finished);
    await button("Clear filters");
    assert.equal(await sort.inputValue(), "Newest");
    assert.equal(await page.getByLabel("Status").inputValue(), "");
    await page.reload();
    await sort.waitFor();
    await order(["From tenant", "Urgent leak", "Dated", ...finished]);
    // A request isn't a payment, so it has its own words for due and overdue. Expenses keep theirs.
    const language = page.locator(".shell .language select:visible");
    const dated = page.locator("article").filter({ has: page.getByRole("heading", { name: "Dated" }) });
    await dated.locator("summary").click();
    for (const [code, due, late, expenses, unpaid] of [["ja", "期限", "作業の期限切れ", "経費", "滞納"], ["ko", "기한", "작업 기한 지남", "비용", "연체"]]) {
      await language.selectOption(code);
      await page.locator('html[lang="' + code + '"] h1').waitFor();
      const text = await dated.innerText();
      assert.match(text, new RegExp("^Dated\\s+" + late + "\\n"));
      assert.match(text, new RegExp(" · " + due + " \\d"));
      assert.match(text, new RegExp("\\n" + due + ": — → "));
      const shown = await page.locator("main").innerText();
      for (const word of [unpaid, "支払期日", "납부 기한"]) assert.ok(!shown.includes(word), code + " " + word);
      await nav(expenses);
      assert.ok((await page.locator("main select").allInnerTexts()).some(options => options.includes(unpaid)));
      await page.goBack();
      await dated.waitFor();
      if (!await dated.locator("details").evaluate(d => d.open)) await dated.locator("summary").click();
    }
    await language.selectOption("en");
    await sort.waitFor();
    // Expenses have their own orders, and the CSV follows the one on screen.
    await page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem("renttracker-v1"));
      const [cost] = saved.data.expenses;
      const add = (title, amount, more) => ({ ...cost, id: title, title, amount, share: 0, responsibility: "Landlord", request: "",
        repeat: "", voided: "", incurred: "2026-01-01", paid: "2026-01-01", due: "", history: [], ...more });
      saved.data.expenses = [add("Old", 9000), add("Recent", 1000, { paid: "2026-01-05" }),
        add("Due later", 3000, { paid: "", due: "2090-01-01", incurred: "2026-01-02" }),
        add("Due first", 2000, { paid: "", due: "2020-01-01", incurred: "2026-01-03" }),
        add("Mistake", 99000, { voided: "Typo", voidDate: "2026-01-04", paid: "2026-01-04" })];
      localStorage.setItem("renttracker-v1", JSON.stringify(saved));
    });
    await page.reload();
    await nav("Expenses");
    const listing = async expected => assert.deepEqual((await page.locator("article > div > div:first-child > div:first-child > strong")
      .allInnerTexts()), expected);
    await page.getByLabel("Payment status").waitFor();
    assert.deepEqual(await sort.locator("option").allInnerTexts(), ["Newest first", "Amount (High to low)", "Due date (Earliest first)"]);
    await listing(["Recent", "Mistake", "Due first", "Due later", "Old"]);
    // Only the payment date shows. An unpaid invoice shows the date it's listed by.
    const entry = title => page.locator("article > div").filter({ hasText: title }).last().innerText();
    assert.match(await entry("Recent"), /Landlord paid Jan 5, 2026/);
    assert.doesNotMatch(await entry("Recent"), /Jan 1, 2026/);
    assert.match(await entry("Due later"), /Jan 2, 2026/);
    await sort.selectOption("Highest amount");
    await listing(["Old", "Due later", "Due first", "Recent", "Mistake"]);
    await sort.selectOption("Due date");
    await listing(["Due first", "Due later", "Recent", "Old", "Mistake"]);
    const [exported] = await Promise.all([page.waitForEvent("download"), button("Export CSV")]);
    const csv = await require("node:fs/promises").readFile(await exported.path(), "utf8");
    assert.deepEqual(csv.match(/Due first|Due later|Recent|Old|Mistake/g), ["Due first", "Due later", "Recent", "Old", "Mistake"]);
    await page.getByLabel("Payment status").selectOption("Unpaid");
    await listing(["Due first", "Due later"]);
    await button("Clear filters");
    assert.equal(await sort.inputValue(), "Due date");
    await page.setViewportSize({ width: 375, height: 740 });
    await fit();
    // A cost on a request can be split between several tenants with a bill that is already filled in.
    await page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem("renttracker-v1"));
      const { data } = saved, [lease] = data.agreements, [request] = data.requests, [cost] = data.expenses;
      const arrangements = { ...lease.arrangements, Custom: "Shared" };
      data.agreements[0] = { ...lease, arrangements };
      for (const [id, name, rule] of [["2", "Mia", "Shared"], ["3", "Noah", "Included"]]) {
        data.rooms.push({ id: "r" + id, property: "p", name: "10" + id });
        data.tenants.push({ id: "t" + id, name });
        data.agreements.push({ ...lease, id: "a" + id, room: "r" + id, tenant: "t" + id, inventory: [], arrangements: { ...arrangements, Custom: rule } });
      }
      data.bills = [];
      data.entries = [];
      data.requests = [{ ...request, id: "pump", title: "Water pump", status: "New", agreement: lease.id, tenant: "t", room: "r", property: "p" }];
      data.expenses = [{ ...cost, id: "pump-cost", title: "Water pump", amount: 100001, share: 0, responsibility: "Landlord", request: "pump",
        property: "p", room: "r", tenant: "t", agreement: lease.id, bill: "", voided: "", repeat: "", incurred: lease.start, paid: lease.start, history: [] }];
      localStorage.setItem("renttracker-v1", JSON.stringify(saved));
    });
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.reload();
    await nav("Requests");
    await page.setViewportSize({ width: 375, height: 740 });
    await expand();
    await fit();
    // The whole flow stays on the request. The button opens the cost with everyone in the property to choose from.
    await button("Split cost");
    await dialog.getByRole("heading", { name: "Split cost" }).waitFor();
    await dialog.getByText("Split between", { exact: true }).waitFor();
    // The request's tenant is ticked. Others are listed even if their agreement doesn't share custom bills.
    assert.deepEqual(await payersListed(), ["Landlord", "Sam", "Mia", "Noah"]);
    assert.deepEqual(await ticked(), [false, true, false, false]);
    await tick("Mia").check();
    // The landlord can take a share as well.
    await tick("Landlord").check();
    for (const [name, amount] of [["Landlord", "33,334"], ["Sam", "33,334"], ["Mia", "33,333"]])
      assert.match(await person(name).innerText(), new RegExp("VND\\s" + amount + "$"));
    // With typed shares, the landlord covers the rest.
    await field("split").selectOption("Manual");
    await part("Sam").fill("40000");
    await part("Mia").fill("20000");
    assert.match(await person("Landlord").innerText(), /VND\s40,001$/);
    assert.ok(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth));
    await field("split").selectOption("Equal");
    await tick("Landlord").uncheck();
    assert.deepEqual(await ticked(), [false, true, true, false]);
    assert.match(await person("Sam").innerText(), /VND\s50,001$/);
    assert.match(await person("Mia").innerText(), /VND\s50,000$/);
    await field("billDue").fill("2090-01-15");
    assert.ok(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth));
    // Typed shares have to add up before anything is saved.
    await field("split").selectOption("Manual");
    assert.ok(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth));
    await part("Sam").fill("70000");
    await part("Mia").fill("30000");
    await button("Save", dialog);
    // The message is part of the footer, so it never covers a field.
    await dialog.locator("footer").getByText("Positive shares must add up to the total.").waitFor();
    assert.equal((await stored()).bills.length, 0);
    await part("Mia").fill("30001");
    await button("Save", dialog);
    await page.getByText("Tenant bill added").waitFor();
    let split = await stored();
    assert.deepEqual([split.bills.length, split.expenses.length, split.expenses[0].bill, split.expenses[0].share],
      [1, 1, split.bills[0].id, 100001]);
    // The request shows who pays and what each of them owes.
    assert.match(await costs.innerText(), /^Water pump\s+VND\s100,001/);
    assert.equal(await costs.getByRole("button", { name: /^Record payment · (Sam|Mia) · Water pump$/ }).count(), 2);
    await costs.getByText(/^Sam owes VND\s70,000 · Due Jan 15, 2090/).waitFor();
    await costs.getByText(/^Mia owes VND\s30,001 · Due Jan 15, 2090/).waitFor();
    assert.equal(await page.getByRole("button", { name: "Split cost" }).count(), 0);
    await fit();
    // It opens with the shares it was saved with. Other changes leave the bill alone, and new shares update it.
    await button("Edit expense");
    assert.deepEqual(await ticked(), [false, true, true, false]);
    assert.equal(await field("split").inputValue(), "Manual");
    assert.deepEqual([await field("paid").count(), await field("direct").count()], [0, 0]);
    await field("supplier").fill("Pump Co");
    await button("Save", dialog);
    await costs.getByText(/Pump Co/).waitFor();
    assert.deepEqual((await stored()).bills, split.bills);
    await button("Edit expense");
    await part("Sam").fill("60000");
    await part("Mia").fill("40001");
    await button("Save", dialog);
    await costs.getByText(/^Mia owes VND\s40,001 · Due Jan 15, 2090/).waitFor();
    assert.deepEqual((await stored()).bills.map(b => [b.id, b.shares.map(s => s.amount)]), [[split.bills[0].id, [60000, 40001]]]);
    // Its bill lists both shares and keeps the tenants when edited, which updates the request.
    await button("View bill");
    await page.getByText("Tenant shares (2) · Manual").waitFor();
    assert.equal(await page.getByText("Your payment to the provider isn’t recorded.").count(), 0);
    await page.setViewportSize({ width: 1366, height: 900 });
    await button("Actions for Water pump · Oak");
    await button("Edit bill");
    assert.deepEqual(await dialog.locator("label.check input").evaluateAll(boxes => boxes.map(box => box.checked)), [true, true, false]);
    await field("split").selectOption("Equal");
    await field("amount").fill("80000");
    await button("Review", dialog);
    await button("Confirm", dialog);
    await page.locator("dialog[open]").waitFor({ state: "hidden" });
    await page.locator(".line .icon").first().click();
    await button("Save", dialog);
    await page.locator("dialog[open]").waitFor({ state: "hidden" });
    const paidBy = await stored();
    await nav("Requests");
    await expand();
    const payer = paidBy.agreements.find(a => a.id === paidBy.entries[0].agreement).tenant;
    const [paidName, owing] = payer === "t" ? ["Sam", "Mia"] : ["Mia", "Sam"];
    await costs.getByText(new RegExp("^" + paidName + " paid VND\\s40,000$")).waitFor();
    await costs.getByText(new RegExp("^" + owing + " owes VND\\s40,000 ")).waitFor();
    // The bill was changed after the cost was saved, so the form shows the bill's shares. A paid share can't be taken away.
    await button("Edit expense");
    assert.equal(await field("split").inputValue(), "Manual");
    assert.match(await person("Landlord").innerText(), /VND\s20,001$/);
    for (const name of ["Sam", "Mia"]) await tick(name).uncheck();
    await button("Save", dialog);
    await dialog.locator("footer").getByText(/^A tenant has already paid more than this\./).waitFor();
    await button("Cancel", dialog);
    // Cancelling the bill leaves the cost with the landlord, so it can be split again.
    await page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem("renttracker-v1"));
      saved.data.entries = [];
      localStorage.setItem("renttracker-v1", JSON.stringify(saved));
    });
    await page.reload();
    await expand();
    await button("View bill");
    await button("Actions for Water pump · Oak");
    await button("Cancel bill");
    await dialog.getByText("The cost stays on its request with you as the payer. You can split it again there.").waitFor();
    await field("reason").fill("Wrong tenants");
    await button("Review", dialog);
    await button("Confirm", dialog);
    await page.getByText("Bill cancelled").waitFor();
    split = await stored();
    assert.deepEqual([split.expenses[0].bill, split.expenses[0].share, split.expenses[0].responsibility], ["", 0, "Landlord"]);
    await nav("Requests");
    await expand();
    await page.getByRole("button", { name: "Split cost" }).waitFor();
    // A new cost can be shared straight away, even without the request's own tenant.
    await button("Add cost");
    await field("title").fill("Pump delivery");
    await field("amount").fill("60000");
    assert.deepEqual(await ticked(), [true, false, false, false]);
    for (const name of ["Mia", "Noah"]) await tick(name).check();
    assert.match(await person("Landlord").innerText(), /VND\s20,000$/);
    await button("Save", dialog);
    await page.getByText("Tenant bill added").waitFor();
    split = await stored();
    assert.deepEqual(split.bills.at(-1).shares, [{ agreement: "a2", amount: 20000 }, { agreement: "a3", amount: 20000 }]);
    for (const name of ["Mia", "Noah"]) await costs.getByText(new RegExp("^" + name + " owes VND\\s20,000 · Due today$")).waitFor();
    // Someone who hasn't used requests yet is shown where they are, until they open the page.
    await page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem("renttracker-v1"));
      Object.assign(saved.data, { requests: [], expenses: [], bills: [], entries: [] });
      localStorage.setItem("renttracker-v1", JSON.stringify(saved));
      localStorage.removeItem("renttracker-requests-found:demo");
      history.replaceState({ rental: { owner: "demo", page: "Dashboard", filters: {} } }, "");
    });
    await page.reload();
    const pointed = page.locator("button[data-tip]:visible");
    await page.locator("nav").getByText("Track repairs and other work here.").waitFor();
    assert.deepEqual(await pointed.allInnerTexts(), ["Requests"]);
    // On a phone the menu is closed, so its button comes first.
    await page.setViewportSize({ width: 375, height: 740 });
    assert.deepEqual(await pointed.evaluateAll(all => all.map(el => el.ariaLabel)), ["Menu"]);
    await page.getByText(/^Open Requests in the navigation menu\./).waitFor();
    await fit();
    // Other pages keep their space on a phone.
    await button("Menu");
    await nav("Payments");
    assert.equal(await pointed.count(), 0);
    await button("Menu");
    assert.deepEqual(await pointed.allInnerTexts(), ["Requests"]);
    await nav("Requests");
    // The page takes over from the menu, which stays quiet from now on.
    assert.deepEqual(await pointed.allInnerTexts(), ["Add request"]);
    await button("Menu");
    await nav("Dashboard");
    await page.reload();
    await page.getByRole("heading", { name: "Dashboard", exact: true }).waitFor();
    assert.equal(await pointed.count(), 0);
    assert.deepEqual(errors, []);
    console.log("Requests, landlord expenses, billing and handover passed");
  } catch (error) {
    console.error(errors, (await page.locator("body").innerText()).slice(-1000));
    throw error;
  } finally { await browser.close(); }
}
run();
