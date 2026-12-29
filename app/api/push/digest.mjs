import { codes, currencyTotals, money, withCurrencies } from "../../currency.mjs";
import { add, ledger } from "../../ledger.mjs";
import { dayGap } from "../../dashboard-data.mjs";
import { collectedRent } from "../../cash-flow.mjs";
import { periods, reportTotals, snapshot } from "../../report-data.mjs";
import { moveInBalance } from "../../rental-workflows.mjs";
import { preference, translator } from "../../i18n.mjs";
import { topics } from "../../notifications.mjs";
import { deadline } from "../../work.mjs";

export async function digest({ data, today, language, options, pending = [], scheduled }) {
  const code = preference(language);
  const t = await translator(code);
  const db = withCurrencies(data);
  const accounts = ledger(db, add(today, 365));
  const rentals = db.agreements.filter(a => !a.cancelled);
  const open = accounts.charges.filter(c => c.left > 0);
  const badge = open.filter(c => c.due < today).length;
  const parts = [];
  function include(key, rows, field) {
    if (!options[key] || !rows.length) return;
    const values = [t(topics[key]), rows.length];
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
    parts.push({ key, line: values.join(" · ") });
  }

  if (pending.length) include("manager", accounts.entries.filter(e => pending.includes(e.id) && !e.voided), "amount");
  if (scheduled) {
    include("requests", db.requests.filter(r => deadline(r, today) &&
      (r.due <= today || r.due === add(today, 3))));
    const rent = open.filter(c => c.type === "Rent");
    include("overdue", rent.filter(c => {
      const late = dayGap(c.due, today);
      return late === 1 || late === 3 || (late >= 7 && late % 7 === 0);
    }), "left");
    include("today", rent.filter(c => c.due === today), "left");
    include("upcoming", rent.filter(c => dayGap(today, c.due) === 3), "left");
    include("bills", open.filter(c => c.type === "Bill" && [0, 3].includes(dayGap(c.due, today))), "left");
    include("ending", rentals.filter(a => a.end && [7, 30].includes(dayGap(today, a.end))));
    include("moveIn", rentals.filter(a => a.start === add(today, 1)));
    include("moveOut", rentals.filter(a => a.end === add(today, 1)));
    include("deposit", rentals.filter(a => a.start === today)
      .map(a => ({ ...a, missing: moveInBalance(a, accounts).deposit })).filter(a => a.missing), "missing");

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
        const values = [t(topics[key]), t("payment", { count: receipts.length })];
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
  return {
    title: "RentTracker", body: parts.map(p => p.line).join("\n").slice(0, 560),
    badge, target, tag: target === "manager" ? "manager" : "daily",
  };
}
