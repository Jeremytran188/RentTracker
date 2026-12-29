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
        const { email } = request.postDataJSON();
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
    await page.goto(url, { timeout: 30000 });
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
    await signup.getByText("User already registered").waitFor();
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
    let portfolio = { revision: 3, data: {
      ...blank,
      properties: [{ id: "p", name: "Test", address: "test address" }],
      rooms: [{ id: "r", name: "1", property: "p" }],
      tenants: [{ id: "t", name: "Test tenant" }],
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
        portfolio = writes[1];
      }
      return route.fulfill({ json: [portfolio] });
    });
    await login(owner, "owner", "en");
    const button = name => owner.getByRole("button", { name, exact: true });
    await button("Properties").click();
    async function remove(accept) {
      await button("Actions for Test").click();
      const dialog = owner.waitForEvent("dialog");
      const click = button("Delete property").click();
      const prompt = await dialog;
      assert.match(prompt.message(), /Permanently delete Test\?/);
      await (accept ? prompt.accept() : prompt.dismiss());
      await click;
    }
    await remove(false);
    assert.equal(writes.length, 0);
    await remove(true);
    await owner.locator("[role=alert]").filter({ hasText: "Records changed or access ended" }).waitFor();
    await remove(true);
    await owner.getByText("Add your first property", { exact: true }).first().waitFor();
    assert.deepEqual(writes, Array(2).fill({ revision: 4, data: {
      ...blank, tenants: [{ id: "t", name: "Test tenant" }],
    }}));
    assert.deepEqual(errors, []);
    console.log("Mocked account isolation and sync checks passed");
  } finally {
    await browser.close();
  }
}
run();
