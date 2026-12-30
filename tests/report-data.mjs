import test from "node:test";
import assert from "node:assert/strict";
import { agingTotals, balanceRows, currencyProperties, cutoff, outstanding, periods, previousPeriod, reportData, reportTotals, snapshot } from "../app/report-data.mjs";
import { add } from "../app/ledger.mjs";

const data = {
  today: "2026-03-20", filters: {},
  index: {
    a: { room: "r", tenant: "t" }, r: { property: "p", name: "101" },
    t: { name: "Ada" }, p: { name: "Maple" },
  },
  receipts: [
    { kind: "Rent", agreement: "a", date: "2026-01-20", amount: 6000 },
    { kind: "Rent", agreement: "a", date: "2026-01-20", amount: 100, voided: true },
    { kind: "Received", agreement: "a", date: "2026-02-01", amount: 900 },
  ],
  charges: [
    { type: "Rent", agreement: "a", due: "2026-02-01", amount: 8000, left: 2000 },
    { type: "Bill", agreement: "a", due: "2026-03-12", amount: 500, left: 500 },
    { type: "Rent", agreement: "a", due: "2026-04-01", amount: 8000, left: 8000 },
  ],
};

test("advance rent is received in January and covers February, excluding voids and deposits", () => {
  const { rows, properties, tenants } = reportData(data);
  assert.deepEqual(rows.map(r => [r.expected, r.collected, r.received]),
    [[0, 0, 6000], [8000, 6000, 0], [0, 0, 0]]);
  assert.deepEqual(properties, [{ id: "p", name: "Maple", rent: 6000, bills: 0, other: 0, deposits: 0, expenses: 0, net: 6000 }]);
  assert.deepEqual(tenants, [{ id: "t", name: "Ada", amount: 2500 }]);
});

test("the report nets rent, bills, kept deposits and paid expenses by property, month and currency", () => {
  const receipt = (kind, amount, date = "2026-03-02") => ({ kind, amount, date, agreement: "a", currency: "USD" });
  const expense = (amount, more) => ({ property: "p", currency: "USD", category: "Repair", amount, paid: "2026-03-05", ...more });
  const receipts = [receipt("Rent", 90000), receipt("Bill", 18000), receipt("Received", 50000), receipt("Deducted", 20000),
    receipt("Returned", 30000), receipt("Refund", 10000), receipt("Rent", 7000, "2026-02-10")];
  const expenses = [expense(20000), expense(18000, { category: "Utilities" }), expense(500, { paid: "" }),
    expense(600, { direct: true }), expense(700, { voided: "Duplicate" }), expense(4000, { property: "q", paid: "2026-02-11" })];
  const index = { ...data.index, q: { name: "Oak" } };
  const { rows, properties, categories } = reportData({ ...data, index, charges: [], receipts, expenses });
  assert.deepEqual(rows.map(r => [r.label, r.rent, r.bills, r.deposits, r.expenses, r.net]),
    [["Feb 2026", 7000, 0, 0, 4000, 3000], ["Mar 2026", 80000, 18000, 20000, 38000, 80000]]);
  assert.deepEqual(properties.map(p => [p.name, p.net]), [["Maple", 87000], ["Oak", -4000]]);
  assert.deepEqual(categories.map(c => [c.id, c.amount]), [["Repair", 24000], ["Utilities", 18000]]);
  const [cad, usd] = reportTotals("Income", ["CAD", "USD"], { charges: [], receipts, expenses });
  assert.deepEqual([usd.received, usd.billsReceived, usd.kept, usd.spent, usd.net], [87000, 18000, 20000, 42000, 83000]);
  assert.equal(cad.net, 0);
  // Paying a bill that has no provider invoice repays nothing, but the money still counts.
  const [, fee] = reportTotals("Income", ["CAD", "USD"], { charges: [], expenses,
    receipts: receipts.map(e => e.kind === "Bill" ? { ...e, noInvoice: true } : e) });
  assert.deepEqual([fee.billsReceived, fee.other, fee.net], [0, 18000, usd.net]);
});

test("monthly pages include gaps and explicit future dates without double counting", () => {
  const input = { ...data, filters: { from: "2025-04-01", to: "2026-04-30" } };
  const recent = reportData(input);
  assert.equal(recent.rows.length, 12);
  assert.equal(recent.rows.at(-1).expected, 8000);
  assert.equal(recent.earlier, true);
  assert.deepEqual(reportData(input, 12).rows.map(r => r.label), ["Apr 2025"]);
});

test("empty results have no balances or receipts", () => {
  const { tenants, properties, rows } = reportData({ ...data, charges: [], receipts: [] });
  assert.deepEqual(tenants, []);
  assert.deepEqual(properties, []);
  assert.equal(rows[0].received, 0);
});

test("a single month shows cumulative receipts through the cutoff without voids or deposits", () => {
  const today = "2026-01-21";
  const { daily } = reportData({ ...data, today, filters: periods(today)["This month"],
    receipts: [...data.receipts, { ...data.receipts[0], amount: 200 }, { ...data.receipts[2], date: today }] });
  assert.equal(daily.length, 21);
  assert.deepEqual(daily.slice(-3).map(row => row.received), [0, 6200, 6200]);
  assert.equal(daily.at(-1).id, today);
  assert.equal(reportData(data).daily, null);
});

test("periods cross year boundaries and clamp the default cutoff to today", () => {
  const ranges = periods("2024-01-10");
  assert.deepEqual(ranges["Last month"], { from: "2023-12-01", to: "2023-12-31" });
  assert.deepEqual(ranges["Last 12 months"], { from: "2023-02-01", to: "2024-01-10" });
  assert.equal(periods("2024-02-01")["This month"].to, "2024-02-29");
  assert.equal(cutoff(ranges["This year"], "2024-01-10"), "2024-01-10");
  assert.equal(cutoff(ranges["Last month"], "2024-01-10"), "2023-12-31");
  assert.equal(cutoff({ to: "2023-12-31", asOf: "2024-01-05" }, "2024-01-10"), "2024-01-05");
});

test("historical balances count advances, exclude later payments and future bills, and match CSV", () => {
  const db = {
    agreements: [{ id: "a", end: "2026-02-28", terms: [
      { start: "2026-02-01", due: "2026-02-01", frequency: "Monthly", amount: 8000 },
    ] }],
    bills: [{ id: "b", due: "2026-03-12", shares: [{ agreement: "a", amount: 500 }] }],
    entries: [...data.receipts, { kind: "Rent", agreement: "a", date: "2026-03-02", amount: 2000 }],
  };
  const asOf = "2026-02-28";
  const before = snapshot(db, data.today, asOf);
  const rows = outstanding(before.charges, asOf);
  assert.deepEqual(balanceRows(rows, data.index, asOf).slice(1), [
    ["Maple", "101", "Ada", "2026-02-01", "Rent", "80.00", "60.00", "20.00", asOf, "USD"],
  ]);
  assert.equal(outstanding(snapshot(db, data.today, "2026-03-02").charges, "2026-03-02").length, 0);
});

test("report tabs group amounts separately and skip inactive balances", () => {
  const units = ["AUD", "CAD", "USD", "VND"];
  const inputs = {
    receipts: [{ currency: "CAD", kind: "Rent", amount: 700 }, { currency: "USD", kind: "Rent", amount: 300, voided: true }],
    charges: [{ currency: "CAD", amount: 800, left: 100 }],
    asOf: data.today,
    balances: [{ currency: "CAD", type: "Rent", due: "2026-03-19", left: 100 }, { currency: "VND", type: "Bill", due: data.today, left: 30000 }],
    current: [{ currency: "USD", credit: 0, held: 300 }, { currency: "USD", credit: 700, held: 100 }],
  };
  const rows = tab => reportTotals(tab, units, inputs);
  assert.deepEqual(rows("Income").map(r => [r.received, r.covered]), [[0, 0], [700, 700], [0, 0], [0, 0]]);
  assert.deepEqual(rows("Outstanding").map(r => [r.currency, r.overdue, r.bills]), [["CAD", 100, 0], ["VND", 0, 30000]]);
  assert.deepEqual(rows("Today").map(r => [r.currency, r.credit, r.held]), [["USD", 700, 400]]);
});

test("currency properties follow leases and expenses, not only the property currency", () => {
  const index = { r1: { property: "p1" }, r2: { property: "p2" } };
  const names = { p1: "Oak", p2: "Maple", p3: "Cedar" };
  const rows = [
    { id: "a1", room: "r1", currency: "USD" }, { id: "a2", room: "r1", currency: "USD" },
    { id: "a3", room: "r2", currency: "VND" }, { id: "e1", property: "p2", room: "r2", currency: "USD" },
    { id: "p3", currency: "VND" },
  ];
  assert.deepEqual(currencyProperties(rows, "USD", index, names), ["Maple", "Oak"]);
  assert.deepEqual(currencyProperties(rows, "VND", index, names), ["Cedar", "Maple"]);
});

test("income compares direct receipts while collection measures scheduled rent covered", () => {
  const rent = { currency: "USD", kind: "Rent", amount: 100 };
  const [usd, cad] = reportTotals("Income", ["USD", "CAD"], {
    charges: [{ currency: "USD", amount: 800, left: 200 }],
    receipts: [{ ...rent, amount: 150 }, { ...rent, kind: "Applied" }],
    previous: [rent, { ...rent, voided: true }, { ...rent, kind: "Bill" }],
  });
  assert.equal(usd.rate, 0.75);
  assert.equal(usd.change, 0.5);
  assert.equal(cad.change, null);
  assert.equal(cad.rate, null);
});

test("rent collection ignores rent that isn't due yet and shows it as upcoming", () => {
  const charge = (due, amount, left) => ({ currency: "USD", due, amount, left });
  const totals = charges => reportTotals("Income", ["USD"], { charges, receipts: [], asOf: "2026-12-05" })[0];
  const row = totals([charge("2026-12-01", 1000, 0), charge("2026-12-05", 500, 200),
    charge("2026-12-20", 1000, 1000), charge("2026-12-25", 700, 300), charge("2026-12-28", 400, 0)]);
  assert.deepEqual([row.expected, row.covered, row.unpaid, row.later, row.laterDue], [1500, 1300, 200, 1300, "2026-12-25"]);
  const early = totals([charge("2026-12-20", 1000, 1000)]);
  assert.deepEqual([early.expected, early.unpaid, early.rate, early.later], [0, 0, null, 1000]);
});

test("receipt comparisons respect month lengths, custom ranges and missing dates", () => {
  const asOf = "2024-03-15";
  assert.deepEqual(previousPeriod(periods(asOf)["This month"], asOf),
    { from: "2024-02-01", to: "2024-02-15" });
  assert.deepEqual(previousPeriod(periods("2024-04-20")["Last month"], "2024-03-31"),
    { from: "2024-02-01", to: "2024-02-29" });
  // A period in progress uses the same days, and a long month never spills past a short one.
  assert.equal(previousPeriod(periods("2024-03-30")["This month"], "2024-03-30").to, "2024-02-29");
  assert.deepEqual(previousPeriod(periods(asOf)["This year"], asOf),
    { from: "2023-01-01", to: "2023-03-15" });
  assert.deepEqual(previousPeriod({ from: "2024-03-11", to: "2024-03-20" }, asOf),
    { from: "2024-03-01", to: "2024-03-05" });
  assert.deepEqual(previousPeriod({ from: "2024-01-02", to: "2024-01-04" }, asOf),
    { from: "2023-12-30", to: "2024-01-01" });
  assert.equal(previousPeriod({}, asOf), null);
  assert.equal(previousPeriod(periods(asOf)["This month"], "2024-02-01"), null);
});

test("aging includes rent and bills once, excludes the cutoff day and splits day 30 from 31", () => {
  const asOf = "2024-03-01";
  const balances = [0, 1, 7, 8, 30, 31].map(days => ({
    type: "Rent", currency: "USD", due: add(asOf, -days), left: 100,
  }));
  balances.push({ type: "Bill", currency: "USD", due: asOf, left: 50 },
    { type: "Bill", currency: "USD", due: "2024-02-29", left: 25 });
  assert.deepEqual(agingTotals(balances, asOf), [225, 200, 100]);
  const [row] = reportTotals("Outstanding", ["USD"], { balances, asOf });
  assert.deepEqual([row.overdue, row.due, row.bills, row.outstanding], [500, 100, 75, 675]);
});
