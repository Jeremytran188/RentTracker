import { add } from "./ledger.mjs";
import { collectedRent } from "./cash-flow.mjs";

export const dayGap = (from, to) => (Date.parse(to) - Date.parse(from)) / 86400000;

export function dashboardData(charges, payments, agreements, today) {
  const through = add(today, 7);
  const monthStart = today.slice(0, 8) + "01";
  const open = charges.filter(c => c.left > 0);
  const due = open.filter(c => c.due <= through);
  const overdue = due.filter(c => c.due < today);
  const recent = payments.filter(e => !e.voided && e.date <= today);
  const endLimit = add(today, 30);
  return {
    through, monthStart, recent,
    overdueRent: overdue.filter(c => c.type === "Rent"),
    rentSoon: due.filter(c => c.type === "Rent" && c.due >= today),
    // A bill counts as unpaid once it is due.
    bills: open.filter(c => c.type === "Bill" && c.due <= today),
    lateBills: overdue.filter(c => c.type === "Bill"),
    laterBills: open.filter(c => c.type === "Bill" && c.due > today),
    collected: recent.filter(e => collectedRent(e) && e.date >= monthStart),
    ending: agreements.filter(a => !a.cancelled && a.end >= today && a.end <= endLimit)
      .sort((a, b) => a.end.localeCompare(b.end)),
    groups: {
      All: due,
      Overdue: overdue,
      "Due today": due.filter(c => c.due === today),
      Upcoming: due.filter(c => c.due > today),
    },
  };
}
