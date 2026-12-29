import test from "node:test";
import assert from "node:assert/strict";
import {
  empty,
  schedule,
  ledger,
  split,
  overlaps,
  advance,
  cents,
} from "../app/ledger.mjs";
const start = "2024-01-31",
  term = { start, due: start, frequency: "Monthly", amount: 52000 };
const a = { id: "a", start, terms: [term] },
  db = { ...empty(), agreements: [a] };
const entry = (amount, kind = "Rent", created = 0) => ({
  amount,
  kind,
  created,
  agreement: "a",
  date: start,
});
test("frequencies and leap year anchors", () => {
  assert.deepEqual(
    ["Weekly", "Fortnightly", "Monthly", "Quarterly"].map((f) =>
      advance(start, f, 1),
    ),
    ["2024-02-07", "2024-02-14", "2024-02-29", "2024-04-30"],
  );
  assert.equal(advance(start, "Monthly", 2), "2024-03-31");
  assert.equal(advance(start, "Monthly", 13), "2025-02-28");
  assert.equal(cents("520.09"), 52009);
});
test("inclusive move-out, change and override", () => {
  const end = "2024-02-09";
  assert.equal(
    schedule({ ...a, end }, end)[0].amount,
    Math.round((52000 * 10) / 29),
  );
  assert.equal(schedule({ ...a, end, override: 0 }, end)[0].amount, 0);
  assert.equal(overlaps({ ...a, end }, { start: end }), true);
  const next = {
    ...term,
    start: "2024-03-15",
    due: "2024-03-16",
    amount: 60000,
  };
  const rows = schedule({ ...a, terms: [term, next] }, next.start);
  assert.equal(rows[0].amount, 52000);
  assert.equal(rows[1].end, "2024-03-14");
  assert.equal(rows[2].amount, 60000);
});
test("refunds come out of the latest unassigned rent and never reopen paid charges", () => {
  const end = "2024-03-30";
  const pay = (entries, horizon = "2024-03-01") => ledger({ ...db, agreements: [{ ...a, end }], entries }, horizon);
  const paid = entry(134000), refund = { ...entry(30000, "Refund", 1), date: "2024-02-20" };
  assert.equal(pay([paid]).credits.a, 30000);
  const after = pay([paid, refund]);
  assert.equal(after.credits.a, 0);
  assert.deepEqual(after.charges.map(c => c.left), [0, 0]);
  assert.equal(pay([paid, { ...refund, voided: "Mistake" }]).credits.a, 30000);
  assert.throws(() => pay([paid, { ...refund, date: "2024-01-30" }]), /refund exceeds/);
  assert.throws(() => pay([{ ...paid, voided: "Bounced" }, refund]), /refund exceeds/);
  // An open lease must not use the returned money for rent that falls due later.
  const open = ledger({ ...db, entries: [paid, refund] }, "2024-03-31");
  assert.equal(open.charges.at(-1).left, 52000);
});
test("partial, advance, multi-charge allocations, void and credit", () => {
  const pay = (entries) => ledger({ ...db, entries }, "2024-03-01");
  const first = entry(30000),
    second = entry(74000);
  assert.equal(pay([first]).charges[0].left, 22000);
  assert.deepEqual(
    pay([first, second]).entries[0].allocations.map((x) => x.amount),
    [22000, 52000],
  );
  assert.equal(pay([first, second, entry(5)]).credits.a, 5);
  assert.equal(
    pay([first, { ...second, voided: "mistake" }]).charges[0].left,
    22000,
  );
});
test("shared bills, manual and rounding", () => {
  assert.deepEqual(
    split(18001, [{}, {}, {}]).map((s) => s.amount),
    [6001, 6000, 6000],
  );
  assert.equal(
    split(18000, [{ amount: 5000 }, { amount: 13000 }])[1].amount,
    13000,
  );
  assert.throws(() => split(100, [{ amount: 30 }]));
  const bills = [
    { id: "b", due: start, shares: [{ agreement: "a", amount: 6000 }] },
  ];
  const rows = ledger(
    { ...db, bills, entries: [{ ...entry(5000, "Bill"), target: "b:a" }] },
    start,
  );
  assert.equal(rows.charges.find((c) => c.type === "Bill").left, 1000);
});
test("advanced targeted payments survive narrower report windows", () => {
  const entries = [{ ...entry(5000), target: "a:2026-01-31" }];
  assert.equal(ledger({ ...db, entries }, start).charges.at(-1).left, 47000);
});
test("deposit deductions, returns and explicit application", () => {
  const entries = [
    entry(10000, "Received"),
    entry(2000, "Deducted"),
    entry(3000, "Returned"),
    { ...entry(5000, "Applied"), target: "a:" + start },
  ];
  const result = ledger({ ...db, entries }, start);
  assert.equal(result.held.a, 0);
  assert.equal(result.charges[0].left, 47000);
  assert.throws(() => ledger({ ...db, entries: entries.slice(1) }, start));
});
