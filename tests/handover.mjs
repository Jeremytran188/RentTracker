import test from "node:test";
import assert from "node:assert/strict";
import { copyItems, initialHandover, isPhoto, newItem, previousInventory, returnTotals, validateItems } from "../app/handover.mjs";
import { settlement } from "../app/rental-workflows.mjs";

const keys = { ...newItem(), name: " Keys ", quantity: "3", notes: " Front door ", condition: "Good" };
const check = { returned: "2", damaged: "1", notes: " Bent " };

test("new agreements use the selected template and renewals prioritize the same room's inventory", () => {
  const room = { id: "r", inventoryTemplate: [keys] };
  const prior = { room: "r", inventory: [{ ...newItem(), name: "Desk", check, photos: ["old"] }] };
  assert.deepEqual(initialHandover(undefined, prior), { items: [] });
  assert.deepEqual(initialHandover({ id: "empty" }), { items: [] });
  for (const renewal of [undefined, { room: "r", inventory: [] }, { ...prior, room: "other" }]) {
    const draft = initialHandover(room, renewal);
    assert.equal(draft.source, "template");
    assert.notEqual(draft.items[0].id, keys.id);
    assert.equal(draft.items[0].name, keys.name);
    draft.items[0].name = "Changed";
    assert.equal(keys.name, " Keys ");
  }
  const draft = initialHandover(room, prior);
  assert.equal(draft.source, "renewal");
  assert.equal(draft.items[0].name, "Desk");
  assert.equal(draft.items[0].photos, undefined);
  assert.equal(draft.items[0].check, undefined);
});

test("reuse only the last completed stay for this room as of move-in", () => {
  const stays = [
    { room: "r", end: "2026-04-01", inventory: [keys] },
    { room: "r", end: "2026-01-15", inventory: [newItem()] },
    { room: "r", end: "2026-06-01", inventory: [newItem()] },
    { room: "other", end: "2026-04-02", inventory: [newItem()] },
    { room: "r", end: "", inventory: [newItem()] },
  ];
  assert.deepEqual(previousInventory(stays, "r", "2026-04-03"), [keys]);
  assert.deepEqual(previousInventory(stays, "r", "2026-04-01"), stays[1].inventory);
  assert.deepEqual(previousInventory(stays, "first", "2026-04-03"), []);
  assert.deepEqual(previousInventory(stays, "r", ""), []);
  const last = { room: "r", end: "2026-04-02" };
  assert.deepEqual(previousInventory([...stays, last], "r", "2026-04-03"), []);
  assert.deepEqual(previousInventory([...stays, { ...last, inventory: [] }], "r", "2026-04-03"), []);
});

test("move-in inventory and returns preserve the original quantities and descriptions", () => {
  assert.deepEqual(validateItems([]), []);
  const [item] = validateItems([{ ...keys, check }]);
  assert.deepEqual(item, { ...keys, name: "Keys", quantity: 3, notes: "Front door",
    check: { returned: 2, damaged: 1, notes: "Bent" } });
  assert.equal(keys.name, " Keys ");
  assert.equal(check.returned, "2");
  assert.deepEqual(returnTotals([item, keys]), { unchecked: 1, missing: 1, damaged: 1 });
  assert.deepEqual(returnTotals([{ ...item, check: { returned: 0, damaged: 0 } }]),
    { unchecked: 0, missing: 3, damaged: 0 });
});

test("templates and renewals start independent inventories without prior photos or checks", () => {
  const original = { ...keys, photos: ["private"], check };
  const [copy] = copyItems([original]);
  assert.notEqual(copy.id, original.id);
  assert.deepEqual(copy, { ...keys, id: copy.id });
  copy.quantity = 9;
  assert.equal(original.quantity, "3");
});

test("invalid names and out of range, empty or fractional quantities cannot be saved", () => {
  assert.throws(() => validateItems([{ ...keys, name: " " }]), /item name/);
  for (const quantity of ["", -1, 0, 2.4, "NaN", 1e18])
    assert.throws(() => validateItems([{ ...keys, quantity }]), /quantities/);
  for (const [returned, damaged] of [[4, 0], [-1, 0], [1, 2], [1, -1], ["", 0], [0, ""], [1.5, 1]])
    assert.throws(() => validateItems([{ ...keys, check: { ...check, returned, damaged } }]), /quantities/);
});

test("inventory problems never trigger an automatic deposit deduction", () => {
  const agreement = { id: "a", end: "2026-01-01", currency: "USD", inventory: validateItems([{ ...keys, check }]) };
  const entries = settlement(agreement, 5000, "2026-01-02", { method: "Cash" });
  assert.deepEqual(entries.map(e => [e.kind, e.amount]), [["Returned", 5000]]);
});

test("photo previews accept only size-bounded inline JPEG data", () => {
  assert.equal(isPhoto("data:image/jpeg;base64,/9j/"), true);
  for (const invalid of ["https://example.org/file.jpg", "data:image/svg+xml;base64,YQ==",
    "data:image/jpeg;base64," + "A".repeat(90000), null])
    assert.equal(isPhoto(invalid), false);
});
