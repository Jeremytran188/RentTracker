import test from "node:test";
import assert from "node:assert/strict";
import { dashboardData, dayGap } from "../app/dashboard-data.mjs";

test("Dashboard separates rent and bills and includes today plus the next seven days", () => {
  const charge = (due, type = "Rent", left = 125) => ({ due, type, left });
  const late = charge("2026-12-30"), bill = charge("2026-12-31", "Bill");
  const today = charge("2027-01-01"), last = charge("2027-01-08");
  const laterBill = charge("2027-02-01", "Bill");
  const data = dashboardData([late, bill, today, last, charge("2027-01-09"), laterBill,
    charge("2026-12-30", "Rent", 0)], [], [], "2027-01-01");
  assert.deepEqual(data.overdueRent, [late]);
  assert.deepEqual(data.bills, [bill]);
  assert.deepEqual(data.lateBills, [bill]);
  assert.deepEqual(data.laterBills, [laterBill]);
  // A bill due today is unpaid but not late.
  assert.deepEqual(dashboardData([bill], [], [], bill.due).lateBills, []);
  assert.deepEqual(data.rentSoon, [today, last]);
  assert.deepEqual(data.groups, { All: [late, bill, today, last], Overdue: [late, bill],
    "Due today": [today], Upcoming: [last] });
});

test("Rent collected includes only valid month-to-date rent payments", () => {
  const rent = date => ({ date, kind: "Rent" });
  const first = rent("2026-12-01"), today = rent("2026-12-25");
  const data = dashboardData([], [rent("2026-12-26"), today, { ...today, kind: "Applied" },
    { ...today, kind: "Bill" }, { ...today, voided: true }, first, rent("2026-11-30")], [], today.date);
  assert.deepEqual(data.collected, [today, first]);
  assert.equal(data.recent.length, 5);
});

test("Ending agreements are sorted, including today and day 30", () => {
  const rows = ["", "2026-12-31", "2026-12-01", "2026-11-30", "2027-01-01"].map(end => ({ end }));
  const { ending } = dashboardData([], [], rows, "2026-12-01");
  assert.deepEqual(ending, [rows[2], rows[1]]);
  assert.equal(dayGap(ending[0].end, ending[1].end), 30);
});
