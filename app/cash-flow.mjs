// The only place that decides what counts as a landlord's income or cost.
// Deposits received and returned stay the tenant's money, so they have no line here.
const lines = { Rent: "rent", Refund: "rent", Bill: "bills", Deducted: "deposits", Applied: "deposits" };
export const depositKinds = ["Received", "Returned", "Deducted", "Applied"];

// A bill payment repays the landlord unless the bill has no provider invoice behind it.
export const receiptLine = entry => entry.voided ? "" : entry.noInvoice && entry.kind === "Bill" ? "other" : lines[entry.kind] || "";
export const collectedRent = entry => receiptLine(entry) === "rent";
export const signedAmount = entry => entry.kind === "Refund" ? -entry.amount : entry.amount;
// A tenant paying the supplier directly never touches the landlord's money.
export const landlordCost = expense => !expense.voided && !expense.direct && !!expense.paid;

// Group receipts and expenses by any key. Each group must hold a single currency.
export function cashFlow(receipts, expenses = [], key = () => "") {
  const groups = new Map();
  function group(row) {
    const id = key(row);
    if (!groups.has(id)) groups.set(id, { rent: 0, bills: 0, other: 0, deposits: 0, expenses: 0, net: 0 });
    return groups.get(id);
  }
  for (const entry of receipts) {
    const line = receiptLine(entry);
    if (!line) continue;
    const total = group(entry), amount = signedAmount(entry);
    total[line] += amount;
    total.net += amount;
  }
  for (const expense of expenses) {
    if (!landlordCost(expense)) continue;
    const total = group(expense);
    total.expenses += expense.amount;
    total.net -= expense.amount;
  }
  return groups;
}

// Money that changed hands, for exports. Keeping or applying a held deposit moves none.
export function cashMovement(entry) {
  if (entry.voided || ["Deducted", "Applied"].includes(entry.kind)) return 0;
  return ["Returned", "Refund"].includes(entry.kind) ? -entry.amount : entry.amount;
}
export function direction(amount) {
  return amount > 0 ? "Money in" : amount < 0 ? "Money out" : "No money moved";
}
