import { codes, currencyTotals, money, withCurrencies } from "../../currency.mjs";
import { active, add, ledger } from "../../ledger.mjs";
import { dayGap } from "../../dashboard-data.mjs";
import { collectedRent } from "../../cash-flow.mjs";
import { periods, reportTotals, snapshot } from "../../report-data.mjs";
import { moveInBalance } from "../../rental-workflows.mjs";
import { preference, translator } from "../../i18n.mjs";
import { instant, lines } from "../../notifications.mjs";
import { deadline, isOpen } from "../../work.mjs";

// The day it happens, 3 and 7 days later, then weekly until it's settled.
const followUp = days => days === 0 || days === 3 || (days >= 7 && days % 7 === 0);

// Rows from push_recipients. A manager's device also has the portfolio's ID and its landlord's email.
export async function digest({ data, today, language, options, pending = [], scheduled, portfolio, owner_email }) {
  const code = preference(language);
  const t = await translator(code);
  const db = withCurrencies(data);
  const accounts = ledger(db, add(today, 365));
  const rentals = db.agreements.filter(a => !a.cancelled);
  const open = accounts.charges.filter(c => c.left > 0);
  // Everything with a due date also gets a notice 3 days ahead and one the day after.
  const remind = due => [-3, 1].includes(dayGap(due, today)) || followUp(dayGap(due, today));
  const badge = open.filter(c => c.due < today).length;
  const parts = [];
  function include(key, rows, field, target = key) {
    if (!options[key] || !rows.length) return;
    const values = [t(lines[target]), rows.length];
    if (options.details) {
      if (rows.length === 1) {
        const a = rows[0].agreement ? db.agreements.find(a => a.id === rows[0].agreement) : rows[0];
        const name = db.tenants.find(person => person.id === a?.tenant)?.name;
        if (name) values.push(String(name).slice(0, 48));
      }
      if (field) {
        for (const { amount, currency } of currencyTotals(rows, field, rows)) {
          values.push(money(amount, currency, code));
        }
      }
    }
    parts.push({ key: target, line: values.join(" · ") });
  }

  if (pending.length) {
    const changed = accounts.entries.filter(e => pending.includes(e.id));
    const received = e => !e.voided && ["Rent", "Bill", "Received"].includes(e.kind);
    include("manager", changed.filter(received), "amount");
    include("outgoing", changed.filter(e => !received(e)), "amount");
    include("newRequests", db.requests.filter(r => pending.includes(r.id) && isOpen(r)));
  }
  if (scheduled) {
    include("requests", db.requests.filter(r => deadline(r, today) && remind(r.due)));
    const due = open.filter(c => remind(c.due));
    const rent = due.filter(c => c.type === "Rent"), bills = due.filter(c => c.type === "Bill");
    include("overdue", rent.filter(c => c.due < today), "left");
    include("today", rent.filter(c => c.due === today), "left");
    include("upcoming", rent.filter(c => c.due > today), "left");
    include("bills", bills.filter(c => c.due <= today), "left");
    include("bills", bills.filter(c => c.due > today), "left", "billsSoon");
    include("invoices", db.expenses.filter(e => !e.voided && !e.direct && !e.paid && e.due && remind(e.due)), "amount");
    include("ending", rentals.filter(a => a.end && [7, 30].includes(dayGap(today, a.end))));
    include("moveIn", rentals.filter(a => a.start === add(today, 1)));
    include("moveOut", rentals.filter(a => a.end === add(today, 1)));
    include("deposit", rentals.filter(a => active(a, today) && followUp(dayGap(a.start, today)))
      .map(a => ({ ...a, missing: moveInBalance(a, accounts).deposit })).filter(a => a.missing), "missing");
    include("depositReturn", rentals.filter(a => a.end && [1, 7, 14].includes(dayGap(a.end, today)))
      .map(a => ({ ...a, held: accounts.held[a.id] })).filter(a => a.held > 0), "held");

    // Use the same cutoff and coverage calculation as Income, excluding today's receipts.
    const monthly = options.monthly && today.endsWith("-01");
    const weekly = options.weekly && new Date(today).getUTCDay() === 1;
    if (monthly || weekly) {
      const previous = snapshot(db, add(today, 365), add(today, -1));
      function report(key, from) {
        const receipts = previous.entries.filter(e => collectedRent(e) && e.date >= from);
        const charges = previous.charges.filter(c => c.type === "Rent" && c.due >= from && c.due < today);
        if (!receipts.length && !charges.length) return;
        const units = codes([...charges, ...receipts]);
        const values = [t(lines[key]), t("payment", { count: receipts.length })];
        if (options.details) {
          for (const { currency, received, rate } of reportTotals("Income", units, { charges, receipts })) {
            values.push(money(received, currency, code));
            if (rate !== null) values.push(t("Collection rate") + " " + rate.toLocaleString(code, { style: "percent" }));
          }
        }
        parts.push({ key, line: values.join(" · ") });
      }
      if (monthly) report("monthly", periods(today)["Last month"].from);
      if (weekly) report("weekly", add(today, -7));
    }
  }
  if (!parts.length) return null;
  const target = parts.length === 1 ? parts[0].key : "summary";
  const tag = parts.every(p => instant.includes(p.key)) ? "changes" : "daily";
  const alert = { title: "RentTracker", body: parts.map(p => p.line).join("\n").slice(0, 560), target };
  if (!portfolio) return { ...alert, badge, tag };
  // One device can follow several portfolios. Keep their alerts apart, and leave the badge to the person's own.
  return { ...alert, portfolio, tag: tag + ":" + portfolio,
    title: "RentTracker · " + (options.details && owner_email || t("Shared portfolio")) };
}
