import { active, add } from "./ledger.mjs";

export function roomStatuses(db, today) {
  const archived = new Set(db.properties.filter(p => p.archived).map(p => p.id));
  const current = new Map(), next = new Map();
  for (const a of db.agreements) {
    if (a.cancelled) continue;
    if (active(a, today)) current.set(a.room, a);
    if (a.start > today && (!next.has(a.room) || a.start < next.get(a.room).start))
      next.set(a.room, a);
  }
  const soon = add(today, 30);
  return db.rooms.map(room => {
    if (room.archived || archived.has(room.property)) return { room, status: "Archived" };
    const agreement = current.get(room.id) || next.get(room.id);
    if (!agreement) return { room, status: "Vacant" };
    const upcoming = agreement.start > today;
    const status = upcoming ? "Upcoming"
      : agreement.end && agreement.end <= soon ? "Ending soon" : "Occupied";
    const rent = upcoming ? agreement.terms[0] : agreement.terms.findLast(t => t.start <= today);
    return { room, status, agreement, rent };
  });
}

export function occupancy(rows) {
  const total = rows.filter(r => r.status !== "Archived").length;
  const vacant = rows.filter(r => r.status === "Vacant").length;
  const upcoming = rows.filter(r => r.status === "Upcoming").length;
  const occupied = total - vacant - upcoming;
  return { total, occupied, vacant, upcoming, percent: total ? Math.round(100 * occupied / total) : 0 };
}
