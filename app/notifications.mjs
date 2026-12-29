import { add } from "./ledger.mjs";
import { periods } from "./report-data.mjs";

export const topics = {
  upcoming: "Rent due in 3 days",
  today: "Rent due today",
  overdue: "Overdue rent",
  bills: "Unpaid bills",
  requests: "Request deadlines",
  ending: "Agreements ending soon",
  moveIn: "Move-in tomorrow",
  moveOut: "Move-out tomorrow",
  deposit: "Outstanding deposit",
  monthly: "Monthly income summary",
  weekly: "Weekly portfolio summary",
  manager: "Manager payments",
  details: "Show names and amounts on the lock screen",
};

export const defaults = Object.fromEntries(Object.keys(topics).map(key =>
  [key, !["weekly", "manager", "details"].includes(key)]));

export function reminderLocation(target, today) {
  const payments = filters => ({ page: "Payments", filters });
  const agreements = status => ({ page: "Agreements", filters: { status } });
  switch (target) {
    case "requests": return { page: "Requests", filters: { status: "Deadlines" } };
    case "today": return payments({ window: "Due today", category: "Rent" });
    case "upcoming": return payments({ window: "Next 7 days", category: "Rent" });
    case "overdue": return payments({ window: "Overdue", category: "Rent" });
    case "bills": return payments({ to: today, category: "Bill" });
    case "ending": case "moveOut": return agreements("Ending soon");
    case "moveIn": return agreements("Upcoming");
    case "deposit": return { page: "Deposits", filters: {} };
    case "manager": return payments({ view: "history" });
    case "monthly": return { page: "Dashboard", filters: { tab: "Income", ...periods(today)["Last month"] } };
    case "weekly": return { page: "Dashboard", filters: { tab: "Income", from: add(today, -7), to: add(today, -1) } };
    case "summary": return { page: "Dashboard", filters: {} };
    case "test": return { page: "Settings", filters: {} };
    default: return null;
  }
}
