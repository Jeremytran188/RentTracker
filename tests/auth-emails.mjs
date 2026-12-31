import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { emails, authTemplate } from "../scripts/auth-emails.mjs";
import { invitation } from "../app/api/invitations/send.mjs";
import { languages } from "../app/i18n.mjs";

const production = "scripts/production/supabase/";
const config = readFileSync(production + "config.toml", "utf8");

// The signature is the only picture, and a background, so the logo still shows when pictures are blocked.
function assertLogo(html, site) {
  assert.doesNotMatch(html, /<img\b/i);
  assert.deepEqual(html.match(/url\([^)]*\)/gi), ["url('" + site + "/email-signature.png')"]);
  assert.match(html, /<td bgcolor="#102f32"/);
  assert.match(html, /aria-hidden="true"[\s\S]*?border-bottom:12px solid #52d6bb[\s\S]*?>RentTracker<\/td>/);
}

test("account mail templates match the shared layout and Supabase configuration", () => {
  assert.match(config, /double_confirm_changes = true/);
  const site = config.match(/^site_url = "([^"]+)"/m)[1];
  const redirects = JSON.parse(config.match(/^additional_redirect_urls = (.+)/m)[1]);
  assert.ok(redirects.includes(site + "/reset-password"));
  for (const [name, copy] of Object.entries(emails)) {
    const file = "templates/" + name + ".html";
    const notification = name.endsWith("_notification");
    const section = notification ? "notification." + name.replace("_notification", "") : "template." + name;
    const settings = config.split("[auth.email." + section + "]")[1].split("[")[0];
    assert.ok(settings.includes('content_path = "./supabase/' + file + '"'));
    if (notification) assert.match(settings, /enabled = true/);
    const html = readFileSync(production + file, "utf8").replaceAll("\r\n", "\n");
    assert.equal(html, authTemplate(copy), "Run node scripts/auth-emails.mjs to refresh " + name);
    assert.deepEqual(Object.keys(copy).sort(), Object.keys(languages).sort());
    assertLogo(html, site);
    assert.ok(html.includes(".Data.language"));
    assert.equal(html.includes("{{ .NewEmail }}"), name === "email_change");
    if (notification) assert.doesNotMatch(html, /href=|ConfirmationURL/);
    else assert.equal(html.match(/href="{{ .ConfirmationURL }}"/g)?.length, 1);
  }
});

test("invitations use the app logo and escape sender and link in each language", async () => {
  for (const code of Object.keys(languages)) {
    const { html } = await invitation("<fake> & owner", code, "https://rent.example.org/?a=1&b=2");
    assert.ok(html.includes('lang="' + code + '"'));
    assertLogo(html, "https://rent.example.org");
    assert.ok(html.includes("&lt;fake&gt; &amp; owner"));
    assert.ok(html.includes('href="https://rent.example.org/?a=1&amp;b=2"'));
  }
});

test("the app serves the signature picture used in emails", () => {
  assert.ok(existsSync("public/email-signature.png"));
});

test("no reminder schedule or HTTP entry point remains", () => {
  const { crons } = JSON.parse(readFileSync("vercel.json", "utf8"));
  assert.ok(crons.some(job => job.path === "/api/cron/rates"));
  assert.ok(!crons.some(job => job.path.includes("reminder")));
  for (const dir of ["reminders", "cron/reminders"]) {
    for (const ext of ["js", "ts"]) assert.equal(existsSync("app/api/" + dir + "/route." + ext), false);
  }
});
