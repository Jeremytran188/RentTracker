import { groupedMoney } from "./currency.mjs";
import { tr } from "./i18n.mjs";
import { tables } from "./ledger.mjs";
import { validateRoom } from "./rental-workflows.mjs";

export const retention = 30 * 86400000;
export const unexpired = (db, now = Date.now()) =>
  (db.trash || []).filter(item => item.deletedAt + retention > now);

function linked(db, table, id) {
  const rooms = new Set(db.rooms.filter(r => r.property === id).map(r => r.id));
  return db.agreements.filter(a => table === "tenants" ? a.tenant === id :
    table === "rooms" ? a.room === id : rooms.has(a.room));
}

export function canDelete(db, table, id) {
  const link = { tenants: "tenant", properties: "property", rooms: "room" }[table];
  if ([...(db.requests || []), ...(db.expenses || [])].some(row => row[link] === id)) return false;
  return ["properties", "rooms", "tenants"].includes(table) &&
    db[table].some(x => x.id === id) && !linked(db, table, id).length &&
    !(table === "properties" && db.bills.some(b => b.property === id));
}

export function archiveWarnings(db, accounts, table, id) {
  const leases = linked(db, table, id);
  const ids = new Set(leases.map(a => a.id));
  const unpaid = accounts.charges.filter(c => ids.has(c.agreement) && c.left > 0);
  const amounts = key => leases.map(a => ({ currency: a.currency, amount: accounts[key][a.id] }))
    .filter(r => r.amount > 0);
  const held = amounts("held"), credit = amounts("credits");
  return [
    unpaid.length && tr("Outstanding") + " · " + groupedMoney(unpaid, "left"),
    held.length && tr("Deposit held") + " · " + groupedMoney(held),
    credit.length && tr("Advance credit") + " · " + groupedMoney(credit),
  ].filter(Boolean);
}

export function setArchived(db, table, id, archived, today) {
  if (archived && linked(db, table, id).some(a => !a.cancelled && (!a.end || a.end >= today)))
    throw Error("End current and future agreements before archiving.");
  return { ...db, [table]: db[table].map(x => x.id === id ? { ...x, archived } : x) };
}

export function validateAgreement(db, row, today) {
  if (row.cancelled || (row.end && row.end < today)) return;
  const room = db.rooms.find(r => r.id === row.room);
  if (!room || room.archived ||
      !db.properties.some(p => p.id === room.property && !p.archived) ||
      !db.tenants.some(t => t.id === row.tenant && !t.archived))
    throw Error("Restore the property, room and tenant before activating this agreement.");
}

export function cancelAgreement(db, id, reason, today) {
  const a = db.agreements.find(a => a.id === id);
  if (!a || a.cancelled || a.start <= today) throw Error("Only upcoming agreements can be cancelled.");
  if (!reason?.trim()) throw Error("Enter a cancellation reason.");
  if (db.entries.some(e => e.agreement === id && !e.voided) ||
      db.bills.some(b => !b.cancelled && b.shares.some(s => s.agreement === id)))
    throw Error("Void linked transactions and cancel linked bills before cancelling this agreement.");
  return { ...a, cancelled: today, cancelReason: reason.trim() };
}

export function recycle(db, table, id, manager, now = Date.now()) {
  if (manager || !canDelete(db, table, id)) throw Error("Only owners can delete unused records.");
  const record = db[table].find(x => x.id === id);
  const rooms = table === "properties" ? db.rooms.filter(r => r.property === id) : [];
  const item = { table, record, rooms, deletedAt: now };
  return { ...db, rooms: db.rooms.filter(r => !rooms.includes(r)),
    [table]: db[table].filter(x => x.id !== id), trash: [...unexpired(db, now), item] };
}

export function recover(db, id, manager, now = Date.now()) {
  const trash = unexpired(db, now);
  const item = trash.find(i => i.record.id === id);
  if (manager || !item) throw Error("Records changed or access ended. Reload before saving.");
  const { table, record, rooms } = item;
  if (table === "rooms") {
    if (!db.properties.some(p => p.id === record.property)) throw Error("Restore the property first.");
    validateRoom(db.rooms, record);
  }
  const ids = new Set([id, ...rooms.map(r => r.id)]);
  if (tables.some(k => db[k].some(r => ids.has(r.id))))
    throw Error("Records changed or access ended. Reload before saving.");
  return { ...db, rooms: [...db.rooms, ...rooms], [table]: [...db[table], record],
    trash: trash.filter(i => i !== item) };
}

// Reference IDs instead of retaining deleted names and contact details in history.
export function logChange(db, table, id, action, actor, at = Date.now()) {
  return { ...db, calendarZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    activity: [...(db.activity || []), { table, id, action, actor, at }] };
}

// A single form can add multiple records, e.g. a new tenant plus a lease.
export function logEdits(db, data, actor) {
  let next = data;
  for (const table of tables) {
    if (db[table] === data[table]) continue;
    const old = new Map(db[table].map(r => [r.id, r]));
    for (const row of data[table]) {
      const before = old.get(row.id);
      if (before === row || (before && JSON.stringify(before) === JSON.stringify(row))) continue;
      const event = !before ? "Created" : row.cancelled && !before.cancelled ? "Cancelled"
        : row.voided && !before.voided ? "Voided" : "Edited";
      next = logChange(next, table, row.id, event, actor);
    }
  }
  return next;
}
