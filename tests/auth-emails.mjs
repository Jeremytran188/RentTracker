import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { emails, authTemplate } from "../scripts/auth-emails.mjs";
import { invitation } from "../app/api/invitations/send.mjs";
import { languages } from "../app/i18n.mjs";

const production = "scripts/production/supabase/";
const config = readFileSync(production + "config.toml", "utf8");

test("account mail templates match the shared layout and Supabase configuration", () => {
  assert.match(config, /double_confirm_changes = true/);
  assert.ok(existsSync("public/rent-tracker-house.png"));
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
    assert.ok(html.includes('{{ .SiteURL }}/rent-tracker-house.png'));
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
    assert.ok(html.includes('src="https://rent.example.org/rent-tracker-house.png"'));
    assert.ok(html.includes("&lt;fake&gt; &amp; owner"));
    assert.ok(html.includes('href="https://rent.example.org/?a=1&amp;b=2"'));
  }
});

test("no reminder schedule or HTTP entry point remains", () => {
  const { crons } = JSON.parse(readFileSync("vercel.json", "utf8"));
  assert.ok(crons.some(job => job.path === "/api/cron/rates"));
  assert.ok(!crons.some(job => job.path.includes("reminder")));
  for (const dir of ["reminders", "cron/reminders"]) {
    for (const ext of ["js", "ts"]) assert.equal(existsSync("app/api/" + dir + "/route." + ext), false);
  }
});
