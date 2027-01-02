// Run against a Supabase-configured build. Google and Supabase are mocked.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");

const site = new URL(process.env.RENTTRACKER_TEST_URL || "http://localhost:3000").origin;
const failed = "Sign-in didn’t finish. Please try again.";

async function run() {
  const browser = await chromium.launch({ channel: "msedge" });
  const errors = [];
  async function device(user) {
    const context = await browser.newContext({ locale: "en-US", serviceWorkers: "block" });
    context.setDefaultTimeout(12000);
    const page = await context.newPage();
    const seen = { redirects: [], updates: [], cancel: false };
    page.on("pageerror", error => errors.push(error.message));
    await context.route("**/*", route => {
      const request = route.request();
      const { origin, pathname, searchParams } = new URL(request.url());
      if (origin === site && !/^\/(auth|rest|api)\//.test(pathname)) return route.continue();
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204 });
      if (pathname === "/auth/v1/authorize") {
        assert.equal(searchParams.get("provider"), "google");
        assert.equal(searchParams.get("prompt"), "select_account");
        const back = new URL(searchParams.get("redirect_to"));
        seen.redirects.push(back.href);
        if (seen.cancel) {
          back.searchParams.set("error", "access_denied");
          back.searchParams.set("error_description", "The user denied the request");
          back.hash = "error=access_denied";
        } else back.hash = "access_token=" + token(user) + "&refresh_token=mock-refresh&expires_in=3600&token_type=bearer";
        return route.fulfill({ contentType: "text/html", body: "<script>location.replace(" + JSON.stringify(back.href) + ")</script>" });
      }
      if (pathname === "/auth/v1/user") {
        if (request.method() === "PUT") {
          seen.updates.push(request.postDataJSON());
          Object.assign(user.user_metadata, request.postDataJSON().data);
        }
        return route.fulfill({ json: user });
      }
      if (pathname.startsWith("/rest/v1/")) return route.fulfill({ json: [] });
      if (pathname === "/api/push") return route.fulfill({ json: {} });
      errors.push(pathname);
      return route.abort();
    });
    return { page, seen };
  }
  const token = user => ["{\"alg\":\"HS256\",\"typ\":\"JWT\"}",
    JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 }), "signature"]
    .map(part => Buffer.from(part).toString("base64url")).join(".");
  const google = page => page.locator(".google");
  try {
    // Cancelling explains itself once, then a new account keeps the invitation and the chosen language.
    const user = { id: "new-google", email: "new@example.com", user_metadata: { full_name: "New" } };
    const { page, seen } = await device(user);
    await page.goto(site + "/?invitation=abc", { timeout: 60000 });
    seen.cancel = true;
    await google(page).click();
    await page.getByText(failed).waitFor();
    assert.equal(new URL(page.url()).searchParams.has("error"), false);
    assert.equal(new URL(page.url()).searchParams.get("invitation"), "abc");
    await page.reload();
    await google(page).waitFor();
    assert.equal(await page.getByText(failed).count(), 0);
    await page.setViewportSize({ width: 360, height: 740 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.locator(".auth select").selectOption("ja");
    await page.locator('html[lang="ja"] form').waitFor();
    seen.cancel = false;
    await google(page).click();
    await page.locator('html[lang="ja"] aside').waitFor();
    assert.deepEqual(seen.redirects, [site + "/?invitation=abc", site + "/?invitation=abc"]);
    assert.deepEqual(seen.updates.map(update => update.data.language), ["ja"]);
    assert.ok(!page.url().includes("access_token"));

    // A saved language wins over the one shown on the sign-in screen. Register offers Google too.
    const known = await device({ id: "known", email: "known@example.com", user_metadata: { language: "ko" } });
    await known.page.goto(site + "/?sign-in");
    await known.page.getByRole("button", { name: "Register", exact: true }).click();
    await known.page.getByRole("heading", { name: "Register", exact: true }).waitFor();
    await google(known.page).click();
    await known.page.locator('html[lang="ko"] aside').waitFor();
    assert.deepEqual(known.seen.redirects, [site + "/"]);
    assert.deepEqual(known.seen.updates, []);
    assert.deepEqual(errors, []);
    console.log("Google sign-in checks passed");
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
