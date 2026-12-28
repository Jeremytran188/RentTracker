import { test } from "node:test";
import assert from "node:assert/strict";
import { add, ledger, sum } from "../app/ledger.mjs";
import { moveInBalance, moveInEntries, agreementStatus, billDefaults, billStatus, checkBillChange, depositState, matchesWindow, occupancyShares, paymentWindow, roomOptions, settlement, switchPaymentTab, validateRoom, withoutProperty } from "../app/rental-workflows.mjs";

test("property deletion removes only its linked records regardless of dates or archive status", () => {
  const db = {
    properties: [{ id: "keep" }, { id: "test" }],
    rooms: [{ id: "r", property: "keep" }, { id: "a", property: "test" }, { id: "b", property: "test", archived: true }],
    tenants: [{ id: "tenant" }],
    agreements: [
      { id: "other", room: "r", tenant: "tenant" },
      { id: "active", room: "a", tenant: "tenant", end: "" },
      { id: "future", room: "a", start: "2099-01-01" },
      { id: "past", room: "b", end: "2020-01-01" },
    ],
    bills: [{ property: "keep" }, { property: "test" }],
    entries: [{ agreement: "other" }, { agreement: "past" }, { agreement: "active" }, { agreement: "future" }],
  };
  const expected = Object.fromEntries(Object.entries(db).map(([key, rows]) => [key, rows.slice(0, 1)]));
  assert.deepEqual(withoutProperty(db, "test"), expected);
  assert.equal(db.agreements.length, 4);
});

const today = "2026-02-28";
const a = { id: "a", start: "2026-02-01", deposit: 40000, terms: [] };
const ended = { ...a, end: "2026-02-27" };
const bill = { id: "b", start: a.start, end: today, due: today, amount: 3000,
  shares: [{ agreement: a.id, amount: 3000 }] };

test("agreement and payment windows have inclusive boundaries and exclude paid charges", () => {
  assert.equal(agreementStatus(a, today), "Active");
  assert.equal(agreementStatus(ended, today), "Ended");
  assert.equal(agreementStatus({ ...a, end: add(today, 30) }, today), "Ending soon");
  assert.equal(agreementStatus({ ...a, start: add(today, 1) }, today), "Upcoming");
  assert.deepEqual([-1,0,1,7,8].map(n => paymentWindow({ due:add(today,n), left:1 },today)),
    ["Overdue", "Due today", "Next 7 days", "Next 7 days", ""]);
  assert.equal(paymentWindow({ due:today, left:0 },today), "");
  const due = [-1, 0, 1, 6, 7, 8];
  const days = window => due.filter(n => matchesWindow({ due: add(today, n), left: 1 }, today, window));
  assert.deepEqual(days("Week"), [-1, 0, 1, 6, 7]);
  assert.deepEqual(days("UpcomingRent"), [0, 1, 6, 7]);
  assert.deepEqual(days("Next 7 days"), [1, 6, 7]);
});

test("payment tabs remember separate dates while sharing tenant and property filters", () => {
  const charges = { to: "2026-02-27", custom: true, property: "p", agreement: "a", tenant: "t" };
  const history = switchPaymentTab(charges, "history");
  assert.equal(history.to, undefined);
  assert.equal(history.agreement, "a");
  const restored = switchPaymentTab({ ...history, from: today, to: today }, "list");
  assert.equal(restored.to, charges.to);
  assert.equal(restored.from, undefined);
  assert.equal(restored.tenant, "t");
  assert.equal(restored.property, "p");
  assert.equal(switchPaymentTab(restored, "history").from, today);
});

test("tenant days include both boundaries, allocate spare cents and preserve totals", () => {
  const shares = occupancyShares(10000, [a, {id:"b", start:"2026-02-15"}], a.start, today);
  assert.deepEqual(shares.map(s => [s.days,s.amount]), [[28,6667],[14,3333]]);
  assert.equal(sum(shares),10000);
  assert.throws(() => occupancyShares(1,[a,ended],a.start,today), /cent/);
  assert.throws(() => occupancyShares(100,[ended],today,today), /dates/);
});

test("bill corrections reject active receipts and applications, cancellation removes charges", () => {
  for (const kind of ["Bill","Applied"]) {
    const entry = {kind,target:"b:a"};
    assert.throws(() => checkBillChange(bill,[entry]), /Void/);
    checkBillChange(bill,[{...entry,voided:"correction"}]);
  }
  assert.equal(ledger({agreements:[a],bills:[{...bill,cancelled:today}],entries:[]},today).charges.length,0);
  assert.equal(billDefaults(bill,true).end,"2026-03-31");
  assert.equal(billDefaults(bill,true).start,"2026-03-01");
  assert.equal(billDefaults(bill,true).parta,30);
  assert.deepEqual([0,500,3000].map(left=>billStatus([{...bill,left}],today)),["Paid","Partially paid","Unpaid"]);
  assert.equal(billStatus([{...bill,left:1}],add(today,1)),"Overdue");
});

test("deposit states and move-out settlement use only the amount still held", () => {
  assert.equal(depositState({ ...a, deposit: 0 }, 0, today).status, "No deposit required");
  assert.equal(depositState({ ...a, deposit: 0 }, 0, today, true).status, "Settled");
  assert.deepEqual([0,100,40000].map(n=>depositState(a,n,today).status),["Missing","Partial","Fully held"]);
  assert.deepEqual(depositState(ended,300,today),{status:"Return pending",missing:0});
  assert.equal(depositState(ended,0,today).status,"Settled");
  assert.throws(()=>settlement(ended,300,today,{deduction:"4"}), /exceeds/);
  assert.throws(()=>settlement(ended,300,today,{deduction:"1"}), /reason/);
  const rows = settlement(ended,300,today,{deduction:"1",reason:"Key",method:"Cash"});
  assert.deepEqual(rows.map(r=>[r.kind,r.amount]),[["Deducted",100],["Returned",200]]);
  assert.equal(ledger({agreements:[ended],bills:[],entries:[
    {agreement:"a",kind:"Received",amount:300,date:a.start},...rows,
  ]},today).held.a,0);
});

test("room names are unique within a property including archived rooms", () => {
  const rooms = [{ id: "a", property: "p", name: "Unit 1", archived: true }];
  const room = { property: "p", name: "  UNIT  1 " };
  assert.throws(() => validateRoom(rooms, room), /already has/);
  validateRoom(rooms, { ...room, id: "a" });
  validateRoom(rooms, { ...room, property: "q" });
});

test("room choices reflect the full requested stay and inclusive move-out", () => {
  const room = { id: "r", name: "Studio", property: "p" };
  const db = { rooms: [room, { ...room, id: "old", archived: true }],
    agreements: [{ room: room.id, start: "2026-04-01", end: "2026-04-20" }] };
  const options = (start, end) => roomOptions(db, "p", start, end);
  assert.deepEqual(options(today, "2026-03-31"), [["r", "Studio", false]]);
  assert.equal(options(today)[0][2], true);
  assert.equal(options("2026-04-20")[0][2], true);
  assert.equal(options("2026-04-21")[0][2], false);
});

test("move-in balances exclude voids and keep deposit receipts separate from rent", () => {
  const agreement = { id: "a", deposit: 300, currency: "JPY", start: today,
    terms: [{ start: today, due: today, frequency: "Weekly", amount: 800 }] };
  const db = { agreements: [agreement], bills: [], entries: [
    { agreement: "a", kind: "Received", date: today, amount: 100, created: 1 },
    { agreement: "a", kind: "Received", date: today, amount: 100, created: 2, voided: "Error" },
    { agreement: "a", kind: "Rent", date: today, amount: 250, created: 3 },
  ] };
  const accounts = ledger(db, today);
  const entries = moveInEntries(agreement, accounts, { date: today, method: "Cash" });
  assert.deepEqual(entries.map(e => [e.kind, e.amount, e.currency]), [
    ["Received", 200, "JPY"], ["Rent", 550, "JPY"],
  ]);
  assert.equal(entries[1].target, "a:" + today);
  assert.notEqual(entries[0].id, entries[1].id);
  db.entries.push(...entries);
  const paid = ledger(db, today);
  assert.equal(paid.held.a, 300);
  assert.equal(moveInBalance(agreement, paid).total, 0);
  assert.throws(() => moveInEntries(agreement, paid, { date: today, method: "Cash" }));
  db.entries.push({ agreement: "a", kind: "Returned", date: add(today, 1), amount: 300 });
  assert.equal(moveInBalance(agreement, ledger(db, today)).total, 0);
});
