import test from "node:test";
import assert from "node:assert/strict";
import { empty, ledger } from "../app/ledger.mjs";
import { reportTotals, todayBalances } from "../app/report-data.mjs";
import { decimal, groupedMoney, minorUnits, currencyLocked, withCurrencies } from "../app/currency.mjs";
import { reportLines, conversionCells, convertReport, rateQueries } from "../app/exchange.mjs";
import { digest } from "../app/api/push/digest.mjs";
import { lookup, dailyRates } from "../app/api/rates/service.mjs";
import { tenantDirectory } from "../app/tenant-directory.mjs";
import { billDefaults, settlement } from "../app/rental-workflows.mjs";

const today = "2026-01-08", due = "2026-01-06", paid = "2026-01-07";
const term = (amount) => ({ start: due, due, frequency: "Monthly", amount });
const portfolio = withCurrencies({
  ...empty(), tenants: [{ id: "t" }],
  properties: [{ id: "p" }, { id: "q", currency: "VND" }],
  rooms: [{ id: "r", property: "p" }, { id: "s", property: "q" }],
  agreements: [
    { id: "a", room: "r", start: due, tenant: "t", terms: [term(30000)] },
    { id: "b", room: "s", start: due, tenant: "t", terms: [term(5000000)] },
  ],
  entries: [{ id: "e", agreement: "b", date: paid, amount: 2000000, kind: "Rent" }],
});

test("currency precision, bill defaults and settlement preserve integer minor units", () => {
  assert.equal(minorUnits("2.50"), 250);
  assert.equal(minorUnits("30000000", "VND"), 30000000);
  assert.equal(minorUnits("1.001", "KWD"), 1001);
  assert.equal(decimal(1001, "KWD"), "1.001");
  assert.equal(decimal(200, "JPY"), "200");
  assert.throws(() => minorUnits("1.1", "VND"));
  assert.throws(() => minorUnits("1e3", "USD"));
  assert.equal(billDefaults({ currency: "JPY", amount: 400, shares: [] }).amount, 400);
  const rows = settlement({ currency: "VND", end: due }, 50000, today,
    { deduction: "20000", reason: "repair", method: "Cash" });
  assert.deepEqual(rows.map(r => r.amount), [20000, 30000]);
});

test("USD legacy data and VND stay separate in tenant balances, ledger and reminders", async () => {
  assert.equal(portfolio.agreements[0].currency, "USD");
  assert.equal(portfolio.entries[0].currency, "VND");
  assert.equal(currencyLocked(portfolio, "q"), true);
  const accounts = ledger(portfolio, today);
  const [tenant] = tenantDirectory(portfolio, accounts, today);
  assert.equal(groupedMoney(tenant.amounts, "balance").replace(/\s/g, ""), "USD300.00·VND3,000,000");
  // Reminders follow up three days after the due date.
  const { body } = await digest({ data: portfolio, today: "2026-01-09", language: "en", options: { overdue: true, details: true }, scheduled: true });
  assert.match(body, /USD\s300.00 · VND\s3,000,000/);
  assert.throws(() => ledger({ ...portfolio, entries: [{ ...portfolio.entries[0], currency: "USD" }] }, today));
});

test("due, receipt and balance dates differ and conversions do not mutate the ledger", () => {
  const { charges, entries } = ledger(portfolio, today);
  const lines = reportLines({ charges, receipts: entries, balances: charges, asOf: today });
  assert.equal(rateQueries(lines, "USD").length, 1);
  const rates = new Map([[due + "VND", 25000], [paid + "VND", 20000], [today + "VND", 24000]]);
  const { data } = convertReport(lines, "USD", rates);
  assert.equal(data.charges[1].amount, 20000);
  assert.equal(data.charges[1].covered, 8000);
  assert.equal(data.receipts[0].amount, 10000);
  assert.equal(data.balances[1].left, 12500);
  assert.equal(charges[1].left, 3000000);
  assert.deepEqual(conversionCells(data.balances[1], "left"), ["125.00", "USD", 1/24000, today, "Frankfurter"]);
});

test("bank amounts outrank manual rates, which override only their target currency", () => {
  const receipts = [{ amount: 123, currency: "USD", date: paid, fx: { currency: "JPY", actual: 182, rate: 150 } }];
  const lines = reportLines({ receipts });
  assert.deepEqual(rateQueries(lines, "JPY"), []);
  assert.equal(convertReport(lines, "JPY").data.receipts[0].amount, 182);
  delete receipts[0].fx.actual;
  assert.equal(convertReport(lines, "JPY").data.receipts[0].amount, 185);
  assert.equal(convertReport(lines, "KWD", new Map([[paid + "KWD", .3]])).data.receipts[0].amount, 369);
});

test("cross rates use one prior day, never future or stale quotes, and fail as a whole", () => {
  const receipts = [{ amount: 10000, currency: "VND", date: today }];
  const lines = reportLines({ receipts });
  const rates = new Map([[paid + "VND", 25000], [paid + "JPY", 150], [today + "JPY", 140]]);
  const result = convertReport(lines, "JPY", rates);
  assert.equal(result.data.receipts[0].amount, 60);
  assert.equal(result.observations[0].date, paid);
  rates.delete(paid + "JPY");
  rates.set("2026-01-09VND", 24000);
  rates.set("2025-12-31VND", 24000);
  rates.set("2025-12-31JPY", 150);
  assert.equal(convertReport(lines, "JPY", rates).data, null);
});

test("cron checks its secret, requests one completed day and only inserts valid USD quotes", async () => {
  const env = { CRON_SECRET: "test", NEXT_PUBLIC_SUPABASE_URL: "https://db.example.org", SUPABASE_SECRET_KEY: "server" };
  const request = new Request("https://example.org", { headers: { authorization: "Bearer test" } });
  assert.equal((await dailyRates(request, {})).status, 401);
  let calls = 0;
  const response = await dailyRates(request, env, async (url, options) => {
    calls++;
    if (calls === 1) {
      assert.match(String(url), /base=USD&date=2026-01-07/);
      return Response.json([
        { date: paid, base: "USD", quote: "USD", rate: 1 },
        { date: paid, base: "USD", quote: "JPY", rate: 150 },
        { date: paid, base: "USD", quote: "VND", rate: -1 },
      ]);
    }
    assert.match(String(url), /exchange_rates/);
    assert.deepEqual(JSON.parse(options.body), [{ date: paid, quote: "JPY", rate: 150 }]);
    return new Response(null, { status: 201 });
  }, new Date(today));
  assert.equal(response.status, 200);
  assert.equal(calls, 2);
});

test("historical request validates scope, authorizes writes and reuses a cached date", async () => {
  const url = "https://example.org/api/rates?from=" + paid + "&to=" + paid + "&quotes=VND";
  const env = { NEXT_PUBLIC_SUPABASE_URL: "https://db.example.org", SUPABASE_SECRET_KEY: "server" };
  const request = new Request(url, { headers: { authorization: "Bearer test" } });
  assert.equal((await lookup(new Request(url), env)).status, 401);
  assert.equal((await lookup(new Request(url + ",ABC"), env)).status, 400);
  let calls = 0;
  const rows = [{ date: paid, quote: "VND", rate: 25000 }];
  const result = await lookup(request, env, async url => {
    calls++;
    if (String(url).includes("/auth/")) return Response.json({ id: "test" });
    assert.match(String(url), /db.example.org/);
    return Response.json(rows);
  }, new Date(today));
  assert.equal(calls, 2);
  assert.deepEqual(await result.json(), { rows, persistent: true });
});

test("an unavailable current feed falls back to a cached day without requesting future rates", async () => {
  const env = { NEXT_PUBLIC_SUPABASE_URL: "https://db.example.org", SUPABASE_SECRET_KEY: "server" };
  const url = "https://example.org/api/rates?from=" + today + "&to=" + today + "&quotes=VND";
  const request = new Request(url, { headers: { authorization: "Bearer test" } });
  const rows = [{ date: paid, quote: "VND", rate: 25000 }];
  const result = await lookup(request, env, async (url, options) => {
    if (String(url).includes("/auth/")) return Response.json({ id: "test" });
    if (String(url).includes("db.example.org")) return Response.json(rows);
    assert.match(String(url), /base=USD&date=2026-01-08/);
    assert.equal(options.next.revalidate, 3600);
    return new Response(null, { status: 503 });
  }, new Date(today));
  assert.deepEqual(await result.json(), { rows, persistent: true });
});

test("on-demand history backfills only positive completed observations and reuses the stored winner", async () => {
  const env = { NEXT_PUBLIC_SUPABASE_URL: "https://db.example.org", SUPABASE_SECRET_KEY: "server" };
  const url = "https://example.org/api/rates?from=" + paid + "&to=" + paid + "&quotes=VND";
  const request = new Request(url, { headers: { authorization: "Bearer test" } });
  const winning = [{ date: paid, quote: "VND", rate: 25100 }];
  let inserted;
  const result = await lookup(request, env, async (url, options) => {
    if (String(url).includes("/auth/")) return Response.json({ id: "test" });
    if (String(url).includes("frankfurter.dev")) return Response.json([
      { date: paid, base: "USD", quote: "VND", rate: 25000 },
      { date: today, base: "USD", quote: "VND", rate: 25500 },
    ]);
    if (options.method === "POST") {
      inserted = JSON.parse(options.body);
      return new Response(null, { status: 201 });
    }
    return Response.json(inserted ? winning : []);
  }, new Date(today));
  assert.deepEqual(inserted, [{ date: paid, quote: "VND", rate: 25000 }]);
  assert.deepEqual(await result.json(), { rows: winning, persistent: true });
});

test("Today only requires rates for nonzero credit and deposits", () => {
  const current = [
    { currency: "AUD", credit: 0, held: 0 },
    { currency: "USD", credit: 100, held: 0 },
    { currency: "VND", credit: 0, held: 25000 },
  ];
  const lines = reportLines({ current, asOf: today });
  assert.deepEqual(rateQueries(lines, "USD").map(q => new URLSearchParams(q).get("quotes")), ["VND"]);
  assert.equal(convertReport(lines, "USD", new Map()).data, null);
  const result = convertReport(lines, "USD", new Map([[today + "VND", 25000]]));
  assert.deepEqual(result.data.current.map(row => [row.credit, row.held]), [[100, 0], [0, 100]]);
});

test("Today separates paid future rent from excess credit and deposits", () => {
  const a = { id: "a", currency: "USD", start: today, end: "2026-04-07",
    terms: [{ start: today, due: today, frequency: "Monthly", amount: 50000 }] };
  const db = { ...empty(), agreements: [a], entries: [
    { agreement: "a", date: today, kind: "Rent", amount: 150000 },
    { agreement: "a", date: today, kind: "Rent", amount: 50000, voided: "mistake" },
  ] };
  const balances = date => todayBalances([a], ledger(db, "2026-06-01"), date);
  assert.deepEqual(balances(today), [{ currency: "USD", prepaid: 100000, credit: 0, held: 0 }]);
  const lines = reportLines({ current: balances(today), asOf: today });
  const result = convertReport(lines, "VND", new Map([[today + "VND", 25000]]));
  assert.equal(result.data.current[0].prepaid, 25000000);
  const tiny = convertReport(lines, "JPY", new Map([[today + "JPY", 0.0001]]));
  assert.equal(reportTotals("Today", ["JPY"], tiny.data)[0].prepaid, 0);
  db.entries.push({ agreement: "a", date: today, kind: "Received", amount: 30000 });
  db.entries[0].amount += 20000;
  assert.deepEqual(balances("2026-02-08"), [{ currency: "USD", prepaid: 50000, credit: 20000, held: 30000 }]);
});
