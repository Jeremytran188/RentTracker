import assert from "node:assert/strict";
import test from "node:test";
import { occupancy, roomStatuses } from "../app/room-status.mjs";

const today = "2026-06-01";
function agreement(room, start, end = "") {
  return { room, start, end, terms: [{ start, amount: 50000 }] };
}
function inventory(agreements) {
  return roomStatuses({
    properties: [{ id: "p" }, { id: "old", archived: true }],
    rooms: [
      ...["a", "b", "c", "d"].map(id => ({ id, property: "p" })),
      { id: "e", property: "p", archived: true },
      { id: "f", property: "old" },
    ],
    agreements,
  }, today);
}

test("occupancy includes move-out day and excludes bookings and archived inventory", () => {
  const rows = inventory([
    agreement("a", "2026-05-01", today),
    agreement("a", "2026-06-02"),
    agreement("b", today, "2026-07-02"),
    agreement("c", "2026-05-01", "2026-05-31"),
    agreement("d", "2026-09-01"),
    agreement("d", "2026-06-05", "2026-08-31"),
  ]);
  assert.deepEqual(rows.map(r => r.status),
    ["Ending soon", "Occupied", "Vacant", "Upcoming", "Archived", "Archived"]);
  assert.equal(rows[3].agreement.start, "2026-06-05");
  assert.deepEqual(occupancy(rows), { total: 4, occupied: 2, vacant: 1, upcoming: 1, percent: 50 });
  assert.equal(occupancy([]).percent, 0);
});

test("ending soon includes day 30 and rent changes only on its effective date", () => {
  const a = agreement("a", "2026-05-01", "2026-07-01");
  a.terms.push({ start: today, amount: 55000 }, { start: "2026-06-02", amount: 60000 });
  const [row] = inventory([a]);
  assert.equal(row.status, "Ending soon");
  assert.equal(row.rent.amount, 55000);
});
