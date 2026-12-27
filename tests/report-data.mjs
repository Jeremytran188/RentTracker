import test from "node:test";
import assert from "node:assert/strict";
import { balanceRows, cutoff, outstanding, periods, reportData, reportTotals, snapshot } from "../app/report-data.mjs";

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
  assert.deepEqual(properties, [{ id: "p", name: "Maple", amount: 6000 }]);
  assert.deepEqual(tenants, [{ id: "t", name: "Ada", amount: 2500 }]);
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
    balances: [{ currency: "CAD", type: "Rent", left: 100 }, { currency: "VND", type: "Bill", left: 30000 }],
    current: [{ currency: "USD", credit: 0, held: 300 }, { currency: "USD", credit: 700, held: 100 }],
  };
  const rows = tab => reportTotals(tab, units, inputs);
  assert.deepEqual(rows("Overview").map(r => [r.received, r.covered]), [[0, 0], [700, 700], [0, 0], [0, 0]]);
  assert.deepEqual(rows("Outstanding").map(r => [r.currency, r.rent, r.bills]), [["CAD", 100, 0], ["VND", 0, 30000]]);
  assert.deepEqual(rows("Today").map(r => [r.currency, r.credit, r.held]), [["USD", 700, 400]]);
});
