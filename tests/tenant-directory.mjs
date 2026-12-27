import test from "node:test";
import assert from "node:assert/strict";
import { matchesTenant, tenantDirectory } from "../app/tenant-directory.mjs";

const today = "2026-10-20";
const db = {
  tenants: [{ id: "t", name: "Jamie", email: "j@example.org", phone: "555-0100" }, { id: "new" }],
  rooms: [{ id: "r", property: "p" }, { id: "s", property: "q" }],
  agreements: [
    { id: "a", tenant: "t", room: "r", start: "2026-01-01", end: today },
    { id: "b", tenant: "t", room: "s", start: "2026-11-01", end: "2026-12-01" },
  ],
};
const accounts = {
  held: { a: 5000, b: 2500 }, credits: { a: 0, b: 100 },
  charges: [
    { agreement: "a", due: "2026-10-19", left: 150 },
    { agreement: "a", due: today, left: 300 },
    { agreement: "b", due: "2026-11-01", left: 900 },
  ],
};

test("tenant status uses inclusive dates and follows the current, next or last room", () => {
  const at = day => tenantDirectory(db, accounts, day)[0];
  assert.equal(at(today).status, "Active");
  assert.equal(at(today).rooms[0].id, "r");
  assert.equal(at("2026-10-21").status, "Upcoming");
  assert.equal(at("2026-10-21").rooms[0].id, "s");
  assert.equal(at("2026-11-01").status, "Active");
  assert.equal(at("2026-12-02").status, "Former");
  assert.equal(tenantDirectory(db, accounts, today)[1].status, "No agreement");
});

test("balances exclude future charges and distinguish due today from overdue", () => {
  const [row] = tenantDirectory(db, accounts, today)[0].amounts;
  assert.deepEqual([row.balance, row.overdue, row.held, row.credit], [450, 150, 7500, 100]);
});

test("tenant search combines contact, room, property, status and balance filters", () => {
  const [row] = tenantDirectory(db, accounts, today);
  const matches = filters => matchesTenant(row, filters, { r: "Maple · Room 1" });
  for (const query of ["JAMIE", "example.org", "5550100", "maple", "room 1"])
    assert.ok(matches({ query, status: "Active", property: "p", balance: "Overdue" }));
  assert.ok(!matches({ property: "q" }));
  assert.ok(!matches({ balance: "No balance" }));
  assert.ok(!matches({ status: "Archived" }));
});
