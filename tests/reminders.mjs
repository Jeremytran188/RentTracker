import assert from "node:assert/strict";
import test from "node:test";
import { empty } from "../app/ledger.mjs";
import { digest, runReminders } from "../app/api/cron/reminders/send.mjs";

const today = "2026-01-05";
const start = "2026-01-01";
const url = "https://rent.example.org";
const agreement = {
  id: "a", start,
  terms: [{ start, due: start, frequency: "Monthly", amount: 52000 }],
};
const bill = (due, amount) => ({
  id: due, due, label: "Private information", shares: [{ agreement: "a", amount }],
});
const portfolio = {
  ...empty(), agreements: [agreement],
  entries: [{ agreement: "a", date: start, amount: 30000, kind: "Rent" }],
  bills: [
    bill(today, 1000), bill("2026-01-12", 2000), bill("2026-01-13", 3000),
    { ...bill(start, 4000), cancelled: true },
  ],
};

test("digest matches dashboard balances without including tenant or bill details", async () => {
  const { text, html } = await digest(portfolio, today, "en", url);
  assert.ok(html.includes(`href="${url}"`));
  assert.match(html, /Overdue/);
  assert.match(html, /turn off email reminders/);
  assert.doesNotMatch(html, /Private/);
  assert.ok(text.includes("Overdue\nRent (1) · USD\u00a0220.00"));
  assert.ok(text.includes("Due today\nBills (1) · USD\u00a010.00"));
  assert.ok(text.includes("Next 7 days\nBills (1) · USD\u00a020.00"));
  assert.doesNotMatch(text, /Private|30\.00|40\.00/);
  const paid = { ...portfolio, entries: [
    ...portfolio.entries,
    { agreement: "a", date: today, amount: 22000, kind: "Rent" },
    { agreement: "a", date: today, amount: 3000, kind: "Received" },
    ...portfolio.bills.slice(0, 2).map(b => ({
      agreement: "a", date: today, amount: b.shares[0].amount, kind: "Applied", target: b.id + ":a",
    })),
  ] };
  assert.equal(await digest(paid, today, "en", url), null);
  paid.entries[1].voided = true;
  assert.match((await digest(paid, today, "en", url)).text, /220\.00/);
});

test("late requests aren't described as late payments", async () => {
  const requests = [{ id: "q", status: "New", due: "2026-01-02" }];
  for (const [code, payment, work] of [["ja", "滞納", "期限切れ"], ["ko", "연체", "기한 지남"], ["en", "Overdue", "Overdue"]]) {
    const { text } = await digest({ ...portfolio, requests }, today, code, url);
    assert.ok(text.includes(payment + "\n"), code);
    assert.ok(text.includes(work + " · 1"), code);
  }
});

test("agreement-only summary includes day 30, excludes day 31 and uses the recipient's locale", async () => {
  const ending = end => ({ ...empty(), agreements: [{ ...agreement, end, terms: [] }] });
  assert.equal(await digest(ending("2026-02-05"), today, "en", url), null);
  const messages = await Promise.all(["vi", "unknown"].map(code =>
    digest(ending("2026-02-04"), today, code, url)));
  assert.match(messages[0].text, /Hợp đồng kết thúc trong 30 ngày tới · 1/);
  assert.match(messages[1].text, /Agreements ending within 30 days · 1/);
});

const env = {
  NEXT_PUBLIC_SUPABASE_URL: "https://db.example.org", SUPABASE_SECRET_KEY: "test-only",
  RESEND_API_KEY: "mail", REMINDER_FROM: "app@example.org", RENTTRACKER_URL: url, CRON_SECRET: "cron",
};
const request = new Request(url, { headers: { authorization: "Bearer cron" } });

test("Gmail claims once across concurrent runs and releases a failed send for retry", async () => {
  const config = { ...env, RESEND_API_KEY: "", REMINDER_FROM: "",
    GMAIL_USER: "sender@gmail.com", GMAIL_APP_PASSWORD: "abcd efgh ijkl mnop" };
  const row = { owner: "a", time_zone: "UTC", last_sent_on: null,
    data: portfolio, language: "en", email: "owner@example.org" };
  let claimed = null;
  const messages = [];
  const http = async (input, options) => {
    const target = new URL(input);
    const body = JSON.parse(options.body);
    if (target.pathname.endsWith("/rpc/reminder_recipients"))
      return Response.json(body.after_owner ? [] : [row]);
    assert.equal(target.pathname, "/rest/v1/email_reminders");
    assert.equal(target.searchParams.get("owner"), "eq.a");
    if (body.last_sent_on) {
      assert.equal(target.searchParams.get("enabled"), "eq.true");
      assert.equal(target.searchParams.get("last_sent_on"), "is.null");
      if (claimed) return Response.json([]);
      claimed = body.last_sent_on;
      return Response.json([{ owner: row.owner }]);
    }
    assert.equal(target.searchParams.get("last_sent_on"), "eq." + claimed);
    claimed = null;
    return new Response(null, { status: 204 });
  };
  const transport = options => {
    assert.equal(options.service, "gmail");
    assert.equal(options.auth.pass, "abcdefghijklmnop");
    return { async sendMail(message) {
      messages.push(message);
      if (messages.length === 1) throw Error("SMTP rejected");
    } };
  };
  const run = () => runReminders(request, config, http, new Date(today), transport);
  assert.equal((await run()).status, 502);
  assert.equal(claimed, null);
  const results = await Promise.all([run(), run()].map(async result => (await result).json()));
  assert.deepEqual(results.map(r => r.sent).sort(), [0, 1]);
  assert.equal(claimed, today);
  assert.equal(messages.length, 2);
  assert.equal(messages[1].to.address, row.email);
  assert.equal(messages[1].from.address, config.GMAIL_USER);
  assert.match(messages[1].text, /220\.00/);
});

test("cron fails closed before reading portfolios", async () => {
  const noNetwork = () => assert.fail("Unexpected network request");
  assert.equal((await runReminders(new Request(url), env, noNetwork)).status, 401);
  assert.equal((await runReminders(request, { ...env, CRON_SECRET: "" }, noNetwork)).status, 401);
  assert.equal((await runReminders(request, { ...env, RESEND_API_KEY: "" }, noNetwork)).status, 503);
});

test("cron paginates, isolates failures, and retries only unsent local days", async () => {
  const now = new Date("2026-01-06T01:00:00Z");
  const owner = {
    owner: "a", email: "a@example.org", time_zone: "America/Los_Angeles",
    language: "en", data: portfolio, last_sent_on: null,
  };
  const rows = [owner, { ...owner, owner: "b", data: empty() },
    { ...owner, owner: "c", email: "c@example.org", time_zone: "Asia/Ho_Chi_Minh" }];
  const sends = [];
  const http = async (input, options) => {
    const target = new URL(input);
    const body = JSON.parse(options.body);
    if (target.pathname.endsWith("/rpc/reminder_recipients"))
      return Response.json(rows.filter(row => !body.after_owner || row.owner > body.after_owner).slice(0, 2));
    if (target.pathname.endsWith("/email_reminders")) {
      const id = target.searchParams.get("owner").slice(3);
      rows.find(row => row.owner === id).last_sent_on = body.last_sent_on;
      return new Response(null, { status: 204 });
    }
    assert.equal(target.href, "https://api.resend.com/emails");
    sends.push([body.to, options.headers["Idempotency-Key"]]);
    return sends.length === 1 ? new Response(null, { status: 500 }) : Response.json({ id: "ok" });
  };
  const run = () => runReminders(request, env, http, now);
  const first = await run();
  assert.equal(first.status, 502);
  assert.deepEqual(await first.json(), { sent: 1, skipped: 1, failed: 1 });
  assert.deepEqual(rows.map(row => row.last_sent_on), [null, null, "2026-01-06"]);
  assert.deepEqual(await (await run()).json(), { sent: 1, skipped: 2, failed: 0 });
  assert.deepEqual(await (await run()).json(), { sent: 0, skipped: 3, failed: 0 });
  assert.deepEqual(sends, [
    [["a@example.org"], "renttracker/a/2026-01-05"],
    [["c@example.org"], "renttracker/c/2026-01-06"],
    [["a@example.org"], "renttracker/a/2026-01-05"],
  ]);
});
