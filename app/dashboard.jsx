import { tr, percentText } from "./i18n.mjs";
import { useState } from "react";
import { ArrowUp, ArrowUpRight, CalendarDays, ChevronDown, CircleCheck, ReceiptText, Wallet } from "lucide-react";
import { codes, currencyTotals, groupedMoney, money } from "./currency.mjs";
import { dayGap } from "./dashboard-data.mjs";
import { cashFlow } from "./cash-flow.mjs";
import { occupancy } from "./room-status.mjs";

const count = (rows, noun) => tr(noun, { count: rows.length });
// A long amount may only wrap after its currency. Split digits read as a different amount.
const wrapping = text => text.split("\u00a0").flatMap((part, i) => i ? ["\u00a0", <wbr key={i} />, part] : part);

export default function Dashboard({
  today, property, data, scope, conversion, inventory, names, pointing, overdueFilters,
  go, jump, panel, blank, person, date, chargeList, history, rentOut, currentBalances, attention,
}) {
  const [group, setGroup] = useState("All");
  const [balancesOpen, setBalancesOpen] = useState(false);
  const { through, monthStart, recent, overdueRent, rentSoon, bills, lateBills, laterBills, collected, ending, groups } =
    data;
  const rooms = inventory.filter(row => !property || row.room.property === property);
  const summary = occupancy(rooms);
  const vacant = rooms.filter(row => row.status === "Vacant");
  const rows = groups[group];
  const ranges = {
    All: "Week",
    Overdue: "Overdue",
    "Due today": "Due today",
    Upcoming: "Next 7 days",
  };

  const currencies = codes(scope);
  const propertyNames = new Map(currencies.map(code => [code,
    scope.filter(p => p.currency === code && p.id).map(p => names[p.id]).join(", ")]));

  const shown = items => conversion ? items.map(row => conversion.get(row)) : items;
  function received(rows) {
    const flow = cashFlow(rows, [], row => row.currency);
    return currencies.map(currency => ({ currency, amount: flow.get(currency)?.rent || 0 }));
  }
  function metric(title, items, detail, filters, Icon, late = false, guided = false) {
    const totals = items === collected ? received(shown(items)) : currencyTotals(shown(items), "left", scope);
    return (
      <button className="metric" onClick={() => go("Payments", { ...filters, property })}
        data-guided={pointing && guided ? "true" : undefined}>
        <span><Icon />{tr(title)}</span>
        <strong className={late ? "late-amount" : undefined}>
          {!totals.length && "—"}
          {totals.map(({ currency, amount }) => {
            const formatted = money(amount, currency);
            return <bdi key={currency} className={amount === 0 ? "metric-zero" : undefined}>
              {totals.length === 1 ? wrapping(formatted) :
                <bdi className="metric-row" title={propertyNames.get(currency)}>
                  <b>{currency}</b>{" "}{formatted.replace(currency, "").trim()}
                </bdi>}
            </bdi>;
          })}
        </strong>
        <small>{detail}</small>
        <ArrowUpRight size={17} />
        {pointing && guided && (
          <em className="task-pointer" aria-hidden="true">
            <ArrowUp size={20} strokeWidth={3} /> {tr("Select overdue rent")}
          </em>
        )}
      </button>
    );
  }

  const dueToday = bills.length - lateBills.length;
  const billDetails = [
    !bills.length && count(bills, "unpaid share"),
    lateBills.length > 0 && <b key="late" className="late-amount">{tr("{{count}} overdue", { count: lateBills.length })}</b>,
    dueToday > 0 && tr("{{count}} due today", { count: dueToday }),
    laterBills.length > 0 && tr("{{amount}} due later", { amount: groupedMoney(shown(laterBills), "left") }),
  ].filter(Boolean).flatMap((part, i) => i ? [" · ", part] : part);

  return <>
    {currencies.length > 1 && <details className="portfolio-currencies">
      <summary>{tr("{{properties}} properties · {{currencies}} currencies", {
        properties: scope.length, currencies: currencies.length,
      })}</summary>
      {currencies.map(code => <div key={code}><b>{code}</b> {propertyNames.get(code)}</div>)}
    </details>}
    <div className="metrics">
      {metric("Overdue rent", overdueRent, count(overdueRent, "late charge"), overdueFilters, Wallet, overdueRent.length > 0, true)}
      {metric("Unpaid bills", bills, billDetails,
        { category: "Bill", ...(bills.length && { to: today }) }, ReceiptText, lateBills.length > 0)}
      {metric("Rent due soon", rentSoon, date(today) + " – " + date(through),
        { window: "UpcomingRent", category: "Rent" }, CalendarDays)}
      {metric("Rent received", collected, count(collected, "payment") + " · " + tr("This month"),
        { from: monthStart, to: today, view: "history", collected: true }, CircleCheck)}
    </div>
    {attention}
    <div className="columns">
      <div>
        {panel("Payment overview", <>
          <div className="overview-tabs" role="group" aria-label={tr("Filter charges")}>
            {Object.entries(groups).map(([label, charges]) =>
              <button key={label} aria-pressed={group === label} onClick={() => setGroup(label)}>
                {tr(label)} <span>{charges.length}</span>
              </button>)}
          </div>
          <p className="overview-caption" role="status">
            {rows.length > 6 && tr("Showing 6 of {{total}}", { total: rows.length }) + " · "}
            {group === "Overdue" ? tr("Past due") : group === "Due today" ? tr("Due today") :
              (group === "All" ? tr("Unpaid through") + " " : tr("After today through") + " ") + date(through)}
          </p>
          {rows.length ? <>
            <div className="line overview-labels" aria-hidden="true">
              <span>{tr("Tenant")}</span><span>{tr("Charge")}</span><span>{tr("Amount")}</span><span>{tr("Status")}</span><span>{tr("Action")}</span>
            </div>
            {chargeList(rows.slice(0, 6))}
          </> : blank("No outstanding charges in this period.")}
        </>, jump("Payments", { property, category: "Outstanding", window: ranges[group] }))}
        {panel("Recent payments",
          recent.length ? history(recent.slice(0, 5)) : blank("No payments recorded yet."),
          jump("Payments", { property, view: "history" }))}
      </div>
      <div>
        {panel("Occupancy", <>
          {summary.total ? <div className="occupancy">
            <div className="ring" style={{ "--filled": summary.percent + "%" }}>
              <strong>{percentText(summary.percent)}</strong>
            </div>
            <div>
              <p><strong>{summary.occupied} {tr("of")} {summary.total}</strong> {tr("rooms occupied")}</p>
              <p>{summary.vacant} {tr("vacant")}</p>
              {summary.upcoming > 0 && <p>{summary.upcoming} {tr("upcoming")}</p>}
            </div>
          </div> : blank("No active rooms. Add a room in Properties.")}
          {summary.total > 0 && <>
            <h3>{tr("Vacant rooms")}</h3>
            {vacant.length ? vacant.map(({ room }) =>
              <div className="row vacancy" key={room.id}>
                <button onClick={() => go("Properties", { property: room.property, room: room.id })}>
                  {names[room.id]}
                </button>
                <button className="icon" aria-label={tr("Create agreement for") + " " + names[room.id]}
                  onClick={() => rentOut(room)}>{tr("Create agreement")}</button>
              </div>) : blank("No vacant rooms.")}
          </>}
        </>, jump("Properties", { property }, "Rooms"))}
        {panel("Agreements ending within 30 days", ending.length ? ending.map(a => {
          const days = dayGap(today, a.end);
          return <div className="row move-out-row" key={a.id}>
            {person(a.id)}
            <span>{date(a.end)}<small>{days === 0 ? tr("Ends today") : tr("day left", { count: days })}</small></span>
          </div>;
        }) : blank("No agreements end in the next 30 days."))}
        <article className="current-balances">
          <h2><button aria-expanded={balancesOpen} onClick={() => setBalancesOpen(!balancesOpen)}>
            {tr("Current balances")} <ChevronDown size={18} />
          </button></h2>
          {balancesOpen && currentBalances}
        </article>
      </div>
    </div>
  </>;
}
