// Run against a Supabase-configured build. Intercept every non-app request.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");

async function run() {
  const browser = await chromium.launch({ channel: "msedge" });
  const url = process.env.RENTTRACKER_TEST_URL || "http://localhost:3000";
  const profiles = new Map();
  const errors = [];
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
        const { email, data } = request.postDataJSON();
        profiles.set(email, { email, id: "new-user", user_metadata: data });
        return reply(profiles.get(email));
      }
      if (pathname === "/auth/v1/token") {
        const { email } = request.postDataJSON();
        account = profiles.get(email) || { email, id: email.split("@")[0], user_metadata: {} };
        profiles.set(email, account);
        return reply({ user: account, access_token: "mock-token", refresh_token: "mock-refresh", token_type: "bearer", expires_in: 3600 });
      }
      if (pathname === "/auth/v1/user") {
        if (request.method() === "PUT") Object.assign(account.user_metadata, request.postDataJSON().data);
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
    await page.locator("article .notice button").last().click();
    await page.locator(".auth input").first().waitFor();
  };
  try {
    const page = await device();
    await page.locator('.auth [name="email"]').fill("draft@example.com");
    await page.locator(".auth select").selectOption("vi");
    await page.locator('html[lang="vi"] form').waitFor();
    assert.equal(await page.locator('[name="email"]').inputValue(), "draft@example.com");
    await login(page, "alice", "vi");
    await page.locator("aside select").selectOption("ko");
    await page.locator('html[lang="ko"] aside select:enabled').waitFor();
    assert.equal(profiles.get("alice@example.com").user_metadata.language, "ko");
    await logout(page);
    await login(page, "bob", "en");
    await page.locator("aside select").selectOption("ja");
    await page.locator('html[lang="ja"] aside select:enabled').waitFor();
    await logout(page);
    await login(page, "alice", "ko");
    const fresh = await device();
    await login(fresh, "alice", "ko");
    const signup = await device();
    await signup.getByRole("button", { name: "Register" }).click();
    await signup.locator(".auth select").selectOption("zh-CN");
    await signup.locator('html[lang="zh-CN"] form').waitFor();
    await signup.locator('[name="email"]').fill("new@example.com");
    await signup.locator('[name="password"]').fill("demo-password");
    await signup.locator("form .primary").click();
    await signup.getByText("请查收邮件中的链接。").waitFor();
    assert.equal(profiles.get("new@example.com").user_metadata.language, "zh-CN");
    assert.deepEqual(errors, []);
    console.log("Mocked account isolation and sync checks passed");
  } finally {
    await browser.close();
  }
}
run();
