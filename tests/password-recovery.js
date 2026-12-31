// Run against a Supabase-configured build. No real Auth or portfolio requests.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");

const site = new URL(process.env.RENTTRACKER_TEST_URL || "http://localhost:3000").origin;
const reset = site + "/reset-password";
const fragment = "#access_token=mock-recovery&refresh_token=mock-refresh&expires_in=3600&token_type=bearer&type=recovery";
const expired = "#error=access_denied&error_code=otp_expired&error_description=expired";
const email = "reset@example.com";
const password = "test-only-password";
const user = { id: "test-owner", email, user_metadata: {} };
const button = (page, name) => page.getByRole("button", { name, exact: true });
const heading = (page, name) => page.getByRole("heading", { name, exact: true }).waitFor();

async function run() {
  const browser = await chromium.launch({ channel: "msedge" });
  try {
    const context = await browser.newContext({ locale: "en-US", serviceWorkers: "block" });
    context.setDefaultTimeout(12000);
    const errors = [], requests = [], updates = [], logouts = [];
    let rejectUpdate = false, failLogout = false, allowLogin = false;
    context.on("page", page => page.on("pageerror", error => errors.push(error.message)));
    await context.route("**/*", route => {
      const request = route.request();
      const { origin, pathname, searchParams } = new URL(request.url());
      if (origin === site && !/^\/(auth|rest|api)\//.test(pathname)) return route.continue();
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204 });
      const reply = (json, status = 200) => route.fulfill({ status, json });
      if (origin === site && pathname === "/api/push" && request.method() === "GET") return reply({});
      if (pathname === "/auth/v1/recover") {
        requests.push([request.postDataJSON().email, searchParams.get("redirect_to")]);
        return reply({});
      }
      if (allowLogin && pathname === "/auth/v1/token") {
        return reply({ user, access_token: "mock-login", refresh_token: "mock-login-refresh",
          expires_in: 3600, token_type: "bearer" });
      }
      if (allowLogin && pathname.startsWith("/rest/v1/") &&
          request.headers().authorization === "Bearer mock-login") return reply([]);
      if (pathname === "/auth/v1/user") {
        if (request.method() === "PUT") {
          updates.push(request.postDataJSON());
          if (rejectUpdate) return reply({ code: "session_expired", message: "Expired" }, 401);
        }
        return reply(user);
      }
      if (pathname === "/auth/v1/logout") {
        logouts.push(searchParams.get("scope"));
        if (failLogout) return reply({ message: "Unavailable" }, 400);
        return route.fulfill({ status: 204 });
      }
      errors.push(pathname);
      return route.abort();
    });
    const original = await context.newPage();
    await original.clock.install();
    await original.goto(site + "/?sign-in");
    await original.getByLabel("Email").fill(email);
    await button(original, "Reset password").click();
    await button(original, "Send reset link").click();
    await heading(original, "Check your email");
    assert.deepEqual(requests, [[email, reset]]);
    assert.ok(await original.getByRole("button", { name: /Resend in/ }).isDisabled());
    await original.clock.fastForward(61000);
    await button(original, "Resend email").click();
    await original.getByText("Reset link requested again.").waitFor();
    assert.deepEqual(requests, [[email, reset], [email, reset]]);

    const page = await context.newPage();
    await page.setViewportSize({ width: 375, height: 720 });
    await page.goto(reset + fragment);
    await heading(page, "Create new password");
    assert.equal(page.url(), reset);
    assert.equal(await button(page, "Back to workspace").count(), 0);
    await heading(original, "Check your email");
    await page.reload();
    await heading(page, "Create new password");
    const fields = page.locator("input");
    const submit = button(page, "Update password");
    await fields.first().fill("short");
    await page.getByText("Weak", { exact: true }).waitFor();
    await fields.last().fill("short");
    await submit.click();
    assert.equal(await fields.first().evaluate(input => input.validity.tooShort), true);
    await fields.first().fill(password);
    await fields.last().fill("different");
    await button(page, "Show password").first().click();
    assert.equal(await fields.first().getAttribute("type"), "text");
    assert.equal(await fields.last().getAttribute("type"), "password");
    await button(page, "Hide password").click();
    await submit.click();
    await page.getByText("Passwords don’t match.").waitFor();
    assert.equal(updates.length, 0);
    await fields.last().fill(password);
    await page.getByText("Passwords match.").waitFor();
    await submit.click();
    await heading(page, "Password updated");
    assert.equal(updates.length, 1);
    assert.equal(updates[0].password, password);
    assert.ok(!("confirmation" in updates[0]));
    assert.deepEqual(logouts, ["global"]);
    await heading(original, "Check your email");
    await button(page, "Sign in").click();
    await heading(page, "Sign in");

    await page.goto(reset);
    await heading(page, "This link is no longer valid");
    await page.goto(site + "/" + expired);
    await heading(page, "This link is no longer valid");
    assert.equal(page.url(), reset);
    await button(page, "Request another link").click();
    await heading(page, "Reset password");
    await page.getByLabel("Email").fill(email);
    await button(page, "Send reset link").click();
    await heading(page, "Check your email");
    assert.equal(requests.length, 3);

    // Legacy root callbacks must also isolate the recovery session.
    await page.goto(site + "/" + fragment);
    await heading(page, "Create new password");
    assert.equal(page.url(), reset);
    const other = await context.newPage();
    await other.goto(site + "/?sign-in");
    await heading(other, "Sign in");
    rejectUpdate = true;
    await fields.first().fill(password);
    await fields.last().fill(password);
    await submit.click();
    await heading(page, "This link is no longer valid");
    rejectUpdate = false;
    failLogout = true;
    await other.goto(reset + fragment);
    await heading(other, "Create new password");
    await other.getByLabel("New password", { exact: true }).fill(password);
    await other.getByLabel("Confirm password").fill(password);
    await button(other, "Update password").click();
    await heading(other, "Password updated");
    await other.getByText("We couldn’t confirm sign-out on all devices.").waitFor();
    await other.reload();
    await heading(other, "This link is no longer valid");
    await other.goto(reset + fragment);
    await heading(other, "Create new password");
    await original.clock.fastForward(3601000);
    await heading(other, "This link is no longer valid");
    await other.reload();
    await heading(other, "This link is no longer valid");

    // An ordinary login in a different tab for the same account must end too.
    failLogout = false;
    allowLogin = true;
    await original.goto(site + "/?sign-in");
    await original.getByLabel("Email").fill(email);
    await original.getByLabel("Password", { exact: true }).fill(password);
    await button(original, "Sign in").click();
    await original.locator("aside").waitFor();
    await other.goto(reset + fragment);
    await heading(other, "Create new password");
    await other.getByLabel("New password", { exact: true }).fill(password);
    await other.getByLabel("Confirm password").fill(password);
    await button(other, "Update password").click();
    await heading(other, "Password updated");
    await heading(original, "Sign in");
    assert.deepEqual(logouts.slice(-2), ["global", "local"]);
    assert.deepEqual(errors, []);
    console.log("Password recovery checks passed");
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
