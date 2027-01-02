// Run against a Supabase-configured build. Intercept every non-app request.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");

async function run() {
  const browser = await chromium.launch({ channel: "msedge" });
  const url = process.env.RENTTRACKER_TEST_URL || "http://localhost:3000";
  const profiles = new Map();
  const errors = [];
  const passwordChanges = [];
  const registrations = [];
  async function device() {
    const page = await browser.newPage({ locale: "en-US", serviceWorkers: "block" });
    page.setDefaultTimeout(6000);
    page.on("pageerror", error => errors.push(error.message));
    let account;
    await page.route("**/*", route => {
      const request = route.request();
      const { origin, pathname } = new URL(request.url());
      if (origin === new URL(url).origin && !/^\/(auth|rest)\//.test(pathname)) return route.continue();
      const reply = json => route.fulfill({ json });
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204 });
      if (pathname === "/auth/v1/signup") {
        registrations.push(request.postDataJSON());
        const { email, data } = request.postDataJSON();
        if (profiles.has(email)) return reply({ email, id: "masked", identities: [] });
        profiles.set(email, { email, id: "new-user", user_metadata: data, identities: [{ provider: "email" }] });
        return reply(profiles.get(email));
      }
      if (pathname === "/auth/v1/token") {
        const { email, password } = request.postDataJSON();
        if (password === "wrong-password") return route.fulfill({ status: 400,
          json: { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" } });
        account = profiles.get(email) || { email, id: email.split("@")[0], user_metadata: {} };
        profiles.set(email, account);
        return reply({ user: account, access_token: "mock-token", refresh_token: "mock-refresh", token_type: "bearer", expires_in: 3600 });
      }
      if (pathname === "/auth/v1/user") {
        if (request.method() === "PUT") {
          const update = request.postDataJSON();
          if (update.password) passwordChanges.push(update);
          Object.assign(account.user_metadata, update.data);
        }
        return reply(account);
      }
      if (pathname === "/auth/v1/logout") return route.fulfill({ status: 204 });
      if (pathname.startsWith("/rest/v1/")) return reply([]);
      errors.push(pathname);
      return route.abort();
    });
    await page.goto(url + "/?sign-in", { timeout: 30000 });
    return page;
  }
  const login = async (page, id, language) => {
    await page.locator('[name="email"]').fill(id + "@example.com");
    await page.locator('[name="password"]').fill("demo-password");
    await page.locator("form .primary").click();
    await page.locator('html[lang="' + language + '"] aside').waitFor();
  };
  const logout = async page => {
    await page.locator("nav button").last().click();
    await page.locator("article .notice").filter({ hasText: "@example.com" }).locator("button").last().click();
    await page.locator(".auth input").first().waitFor();
  };
  try {
    const page = await device();
    const tagline = "All your properties, rent, bills, and income in one place. Wherever they are, whatever the currency.";
    await page.getByText(tagline, { exact: true }).waitFor();
    assert.equal(await page.locator(".brand").innerText(), "RentTracker");
    assert.equal(await page.locator('meta[name="description"]').getAttribute("content"), tagline);
    await page.locator('.auth [name="email"]').fill("draft@example.com");
    await page.locator(".auth select").selectOption("vi");
    await page.locator('html[lang="vi"] form').waitFor();
    assert.match(await page.locator(".tagline").innerText(), /tiền thuê/);
    assert.equal(await page.locator('[name="email"]').inputValue(), "draft@example.com");
    await page.locator('[name="password"]').fill("wrong-password");
    await page.locator("form .primary").click();
    await page.getByText("Nếu bạn đã đăng ký bằng Google hoặc Microsoft").waitFor();
    await login(page, "alice", "vi");
    await page.locator("aside select").selectOption("ko");
    await page.locator('html[lang="ko"] aside select:enabled').waitFor();
    assert.equal(profiles.get("alice@example.com").user_metadata.language, "ko");
    await logout(page);
    await login(page, "bob", "en");
    await page.getByText(tagline, { exact: true }).waitFor();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("button", { name: "Change password" }).click();
    await page.getByLabel("New password", { exact: true }).fill("12345678");
    await page.getByLabel("Confirm password").fill("12345679");
    await page.getByText("Passwords don’t match.").waitFor();
    await page.locator("form .primary").click();
    assert.equal(passwordChanges.length, 0);
    await page.getByLabel("Confirm password").fill("12345678");
    await page.getByText("Passwords match.").waitFor();
    await page.locator("form .primary").click();
    await page.locator("aside").waitFor();
    assert.equal(passwordChanges.length, 1);
    assert.equal(passwordChanges[0].password, "12345678");
    assert.ok(!("confirmation" in passwordChanges[0]));
    await page.getByRole("button", { name: "Dashboard", exact: true }).click();
    await page.locator("aside select").selectOption("ja");
    await page.locator('html[lang="ja"] aside select:enabled').waitFor();
    await logout(page);
    await login(page, "alice", "ko");
    const fresh = await device();
    await login(fresh, "alice", "ko");
    const signup = await device();
    assert.equal(await signup.locator('[name="confirmation"], .password-strength').count(), 0);
    await signup.getByRole("button", { name: "Register" }).click();
    await signup.getByText(tagline, { exact: true }).waitFor();
    await signup.locator('[name="email"]').fill("alice@example.com");
    const password = signup.locator('[name="password"]');
    const confirmation = signup.locator('[name="confirmation"]');
    for (const [value, rating, segments] of [
      ["password", "Weak", 1], ["birch rocket window amber", "Strong", 3], ["demo-password", "Fair", 2],
    ]) {
      await password.fill(value);
      await signup.getByText(rating, { exact: true }).waitFor();
      assert.equal(await signup.locator(".strength-bar .filled").count(), segments);
    }
    await confirmation.fill("demo");
    assert.equal(await signup.locator("#password-match").textContent(), "");
    await confirmation.press("Enter");
    await signup.getByText("Passwords don’t match.").waitFor();
    assert.equal(registrations.length, 0);
    await confirmation.fill("demo-password");
    await signup.getByText("Passwords match.").waitFor();
    await signup.locator("form .primary").click();
    await signup.getByText("This email already has an account.").waitFor();
    assert.ok(!("confirmation" in registrations[0]));
    await signup.locator(".auth select").selectOption("zh-CN");
    await signup.locator('html[lang="zh-CN"] form').waitFor();
    await signup.getByText("两次输入的密码一致。").waitFor();
    await signup.locator('[name="email"]').fill("new@example.com");
    await signup.locator('[name="password"]').fill("demo-password");
    await signup.locator("form .primary").click();
    await signup.getByText("请查收邮件中的链接。").waitFor();
    assert.equal(await password.inputValue(), "");
    assert.equal(profiles.get("new@example.com").user_metadata.language, "zh-CN");
    const first = await device();
    await first.locator('[name="email"]').fill("new@example.com");
    await first.locator('[name="password"]').fill("demo-password");
    await first.locator("form .primary").click();
    const choice = first.locator('select[name="language"]');
    await choice.waitFor();
    assert.equal(await choice.inputValue(), "zh-CN");
    await choice.selectOption("ja");
    await first.locator("form .primary").click();
    await first.locator('html[lang="ja"] aside').waitFor();
    await login(await device(), "new", "ja");
    const owner = await device();
    const blank = { properties: [], rooms: [], tenants: [], agreements: [], bills: [], entries: [] };
    const disconnected = await device();
    const offlineOwner = "11111111-2222-3333-4444-555555555555";
    let direct = 0, relayed = 0;
    await disconnected.route("**/rest/v1/portfolios?*", route => {
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204 });
      direct++;
      return route.abort("namenotresolved");
    });
    await disconnected.route("**/api/portfolio?*", route => {
      relayed++;
      assert.equal(route.request().headers().authorization, "Bearer mock-token");
      assert.equal(new URL(route.request().url()).searchParams.get("owner"), offlineOwner);
      return relayed === 1 ? route.fulfill({ status: 502 }) :
        route.fulfill({ json: { revision: 2, data: { ...blank,
          properties: [{ id: "p", name: "Recovered house", currency: "USD" }] } } });
    });
    await disconnected.locator('[name="email"]').fill(offlineOwner + "@example.com");
    await disconnected.locator('[name="password"]').fill("demo-password");
    await disconnected.locator("form .primary").click();
    await disconnected.getByText(/Couldn’t load your portfolio/).waitFor();
    assert.equal(await disconnected.locator("aside").count(), 0);
    assert.deepEqual([direct, relayed], [1, 1]);
    await disconnected.getByRole("button", { name: "Try again" }).click();
    await disconnected.getByRole("button", { name: "Properties", exact: true }).click();
    await disconnected.getByRole("button", { name: "Actions for Recovered house" }).waitFor();
    assert.deepEqual([direct, relayed], [2, 2]);
    await disconnected.close();
    let portfolio = { revision: 3, data: {
      ...blank,
      properties: [{ id: "p", name: "Test", address: "test address" }, { id: "x", name: "Unused", address: "empty" }],
      rooms: [{ id: "r", name: "1", property: "p" }, { id: "y", name: "2", property: "x" }],
      tenants: [{ id: "t", name: "Test tenant" }, { id: "z", name: "Spare" }],
      agreements: [{ id: "a", tenant: "t", room: "r", arrangements: {}, deposit: 0,
        start: "2026-01-01", end: "", advance: true,
        terms: [{ start: "2026-01-01", due: "2026-01-01", amount: 1200, frequency: "Monthly" }] }],
    }};
    const writes = [];
    await owner.route("**/rest/v1/portfolios?*", route => {
      const request = route.request();
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204 });
      if (request.method() === "PATCH") {
        writes.push(request.postDataJSON());
        if (writes.length === 1) return route.fulfill({ json: [] });
        portfolio = writes.at(-1);
      }
      return route.fulfill({ json: [portfolio] });
    });
    await login(owner, "owner", "en");
    const button = name => owner.getByRole("button", { name, exact: true });
    await button("Properties").click();
    await button("Actions for Test").click();
    assert.equal(await button("Delete property").count(), 0);
    assert.equal(await button("Archive property").count(), 0);
    await owner.keyboard.press("Escape");
    async function remove() {
      await button("Actions for Unused").click();
      await button("Delete property").click();
      await owner.getByText(/You can restore this from Settings/).waitFor();
    }
    await remove();
    await button("Cancel").click();
    assert.equal(writes.length, 0);
    await remove();
    await button("Move to recycle bin").click();
    await owner.locator("[role=alert]").filter({ hasText: "Records changed or access ended" }).waitFor();
    await button("Move to recycle bin").click();
    await button("Undo").waitFor();
    assert.deepEqual(writes.map(w => w.revision), [4, 4]);
    assert.deepEqual(portfolio.data.rooms.map(r => r.id), ["r"]);
    assert.equal(portfolio.data.trash[0].rooms[0].id, "y");
    await button("Undo").click();
    await button("Actions for Unused").click();
    await button("Archive property").click();
    await button("Archive property").click();
    await button("Undo").click();
    await button("Actions for Unused · 2").click();
    await button("Delete room").click();
    await button("Move to recycle bin").click();
    await button("Undo").waitFor();
    await button("Tenants").click();
    await button("Actions for Spare").click();
    await button("Delete tenant").click();
    await button("Move to recycle bin").click();
    await button("Undo").waitFor();
    await button("Settings").click();
    await owner.reload();
    await owner.getByRole("heading", { name: "Recycle bin (2)" }).waitFor();
    assert.equal(await button("Restore").count(), 0);
    await owner.locator("summary").filter({ hasText: "Recycle bin" }).click();
    await owner.setViewportSize({ width: 360, height: 740 });
    assert.ok(await owner.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await button("Restore").first().click();
    await owner.getByRole("heading", { name: "Recycle bin (1)" }).waitFor();
    await button("Restore").click();
    await owner.getByRole("heading", { name: "Recycle bin (0)" }).waitFor();
    assert.equal(portfolio.data.activity.length, 8);
    assert.equal(portfolio.data.agreements.length, 1);
    assert.equal(portfolio.data.rooms.length, 2);
    assert.equal(portfolio.data.tenants.length, 2);
    await owner.setViewportSize({ width: 1280, height: 800 });
    await button("Agreements").click();
    const leaseActions = button("Actions for Test tenant · Test · 1");
    await leaseActions.click();
    await button("End agreement").click();
    await owner.locator('dialog [name="end"]').fill("2026-01-31");
    await button("Review").click();
    await button("Confirm").click();
    await button("Properties").click();
    await button("Actions for Test").click();
    assert.equal(await button("Delete property").count(), 0);
    await button("Archive property").click();
    await owner.getByText("These balances will remain open.").waitFor();
    await button("Archive property").click();
    await button("Undo").waitFor();
    await button("Agreements").click();
    await leaseActions.click();
    assert.equal(await button("Renew agreement").count(), 0);
    await button("Edit end date").click();
    await owner.locator('dialog [name="end"]').fill("2099-01-01");
    await button("Review").click();
    await owner.getByText(/Restore the property, room and tenant/).waitFor();
    await owner.keyboard.press("Escape");
    await button("Properties").click();
    await button("Archived (1)").click();
    await button("Actions for Test").click();
    await button("Restore property").click();
    await owner.getByText("Test restored").waitFor();
    await button("Tenants").click();
    await button("Actions for Test tenant").click();
    await button("Archive tenant").click();
    await button("Archive tenant").click();
    await button("Undo").waitFor();
    await button("Archived (1)").click();
    await button("Actions for Test tenant").click();
    await button("Restore tenant").click();
    await owner.getByText("Test tenant restored").waitFor();
    portfolio.data.agreements.push({ ...portfolio.data.agreements[0], id: "future", start: "2098-01-01", end: "",
      terms: [{ start: "2098-01-01", due: "2098-01-01", amount: 2400, frequency: "Monthly" }] });
    await owner.reload();
    await button("Agreements").click();
    await button("Filters").click();
    await owner.getByLabel("Agreement status").selectOption("Upcoming");
    await leaseActions.click();
    await button("Cancel agreement").click();
    await owner.locator('dialog [name="reason"]').fill("Duplicate booking");
    await button("Review").click();
    await button("Confirm").click();
    await owner.locator("article").filter({ hasText: "Duplicate booking" }).waitFor();
    assert.equal(portfolio.data.agreements[1].cancelReason, "Duplicate booking");
    await button("Properties").click();
    await button("Actions for Test").click();
    assert.equal(await button("Delete property").count(), 0);
    await button("Archive property").waitFor();
    assert.deepEqual(errors, []);
    console.log("Mocked account isolation and sync checks passed");
  } finally {
    await browser.close();
  }
}
run();
