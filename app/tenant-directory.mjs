import { active } from "./ledger.mjs";

export function tenantDirectory(db, accounts, today) {
  const rows = new Map(db.tenants.map(tenant => [tenant.id, {
    tenant, agreements: [], amounts: [],
  }]));
  const byAgreement = new Map();
  for (const a of db.agreements) {
    if (a.cancelled) continue;
    const row = rows.get(a.tenant);
    row.agreements.push(a);
    const currency = a.currency || "USD";
    let total = row.amounts.find(r => r.currency === currency);
    if (!total) {
      total = { currency, balance: 0, overdue: 0, held: 0, credit: 0 };
      row.amounts.push(total);
    }
    total.held += accounts.held[a.id];
    total.credit += accounts.credits[a.id];
    byAgreement.set(a.id, total);
  }
  for (const c of accounts.charges) {
    if (!c.left || c.due > today) continue;
    const row = byAgreement.get(c.agreement);
    row.balance += c.left;
    if (c.due < today) row.overdue += c.left;
  }
  const rooms = new Map(db.rooms.map(r => [r.id, r]));
  for (const row of rows.values()) {
    row.hasOverdue = row.amounts.some(r => r.overdue > 0);
    row.hasBalance = row.amounts.some(r => r.balance > 0);
    const current = row.agreements.filter(a => active(a, today));
    const upcoming = row.agreements.filter(a => a.start > today);
    const former = row.agreements.filter(a => a.end && a.end < today);
    row.status = current.length ? "Active" : upcoming.length ? "Upcoming"
      : former.length ? "Former" : "No agreement";
    // Show all current rooms, otherwise the next move-in or last move-out.
    const locations = current.length ? current : upcoming.length
      ? upcoming.sort((a, b) => a.start.localeCompare(b.start)).slice(0, 1)
      : former.sort((a, b) => b.end.localeCompare(a.end)).slice(0, 1);
    row.rooms = locations.map(a => rooms.get(a.room));
  }
  return [...rows.values()];
}

export function matchesTenant(row, filters, names) {
  const { tenant, rooms, status, hasBalance, hasOverdue } = row;
  if (!!tenant.archived !== (filters.status === "Archived")) return false;
  if (filters.status && !tenant.archived && filters.status !== status) return false;
  if (filters.property && !rooms.some(r => r.property === filters.property)) return false;
  if (filters.balance === "Outstanding" && !hasBalance) return false;
  if (filters.balance === "Overdue" && !hasOverdue) return false;
  if (filters.balance === "No balance" && hasBalance) return false;
  const query = filters.query?.trim().toLowerCase();
  if (!query) return true;
  const digits = query.replace(/\D/g, "");
  return [tenant.name, tenant.phone, tenant.email, ...rooms.map(r => names[r.id])]
    .some(value => value?.toLowerCase().includes(query)) ||
    (!!digits && /^[+()\d\s.-]+$/.test(query) && !!tenant.phone?.replace(/\D/g, "").includes(digits));
}
