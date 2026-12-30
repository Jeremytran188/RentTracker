import { add } from "./ledger.mjs";
import { periods } from "./report-data.mjs";

export const topics = {
  upcoming: "Rent due in 3 days",
  today: "Rent due today",
  overdue: "Overdue rent",
  bills: "Unpaid bills",
  invoices: "Supplier invoices to pay",
  requests: "Request deadlines",
  ending: "Agreements ending within 30 days",
  moveIn: "Move-in tomorrow",
  moveOut: "Move-out tomorrow",
  deposit: "Outstanding deposit",
  depositReturn: "Deposits to return",
  monthly: "Monthly income summary",
  weekly: "Weekly portfolio summary",
  manager: "Manager payments",
  outgoing: "Manager refunds, deductions and voids",
  newRequests: "New requests from the landlord",
  details: "Show names and amounts on the lock screen",
};
// Lines in an alert. Bills that aren't due yet share the Unpaid bills switch but need their own words and link.
export const lines = { ...topics, billsSoon: "Bills due in 3 days" };

// Sent as soon as the other person saves. Everything else waits for the daily alert.
export const instant = ["manager", "outgoing", "newRequests"];
const landlordOnly = ["monthly", "weekly", "manager", "outgoing"];
const managerOnly = ["newRequests"];
export const topicsFor = shared => Object.keys(topics).filter(key => !(shared ? landlordOnly : managerOnly).includes(key));
export const defaultsFor = shared => Object.fromEntries(topicsFor(shared).map(key =>
  [key, !["weekly", "details"].includes(key)]));

export function reminderLocation(target, today) {
  const payments = filters => ({ page: "Payments", filters });
  const agreements = status => ({ page: "Agreements", filters: { status } });
  switch (target) {
    case "requests": return { page: "Requests", filters: { status: "Deadlines" } };
    case "today": return payments({ window: "Due today", category: "Rent" });
    case "upcoming": return payments({ window: "Next 7 days", category: "Rent" });
    case "overdue": return payments({ window: "Overdue", category: "Rent" });
    case "bills": return payments({ to: today, category: "Bill" });
    case "billsSoon": return payments({ window: "Next 7 days", category: "Bill" });
    case "invoices": return { page: "Expenses", filters: { status: "Unpaid" } };
    case "newRequests": return { page: "Requests", filters: { status: "Open" } };
    case "ending": case "moveOut": return agreements("Ending soon");
    case "moveIn": return agreements("Upcoming");
    case "deposit": case "depositReturn": return { page: "Deposits", filters: {} };
    case "manager": case "outgoing": return payments({ view: "history" });
    case "monthly": return { page: "Dashboard", filters: { tab: "Income", ...periods(today)["Last month"] } };
    case "weekly": return { page: "Dashboard", filters: { tab: "Income", from: add(today, -7), to: add(today, -1) } };
    case "summary": return { page: "Dashboard", filters: {} };
    case "test": return { page: "Settings", filters: {} };
    default: return null;
  }
}
