import { CalendarClock, Plus, ArrowUpRight, Wrench, ReceiptText } from "lucide-react";
import { tr, calendarDate as date, locale } from "./i18n.mjs";
import { sum } from "./ledger.mjs";
import { money, groupedMoney, decimal } from "./currency.mjs";
import { periods } from "./report-data.mjs";
import { Photos } from "./handover.jsx";
import { categories, statuses, matchesWork, cashFlow, isOpen, waiting, deadline, activeBill } from "./work.mjs";
import s from "./work.module.css";

function summary(rows, status, today) {
  return rows.filter(r => !status || (status === "Open" ? isOpen(r) :
    status === "Deadlines" ? deadline(r, today) : r.status === status || deadline(r, today) === status));
}

function Metrics({ rows, status, today, choose }) {
  return <div className={s.metrics}>{["Open", "Overdue", "Due soon", "Completed"].map(key =>
    <button key={key} aria-pressed={status === key} onClick={() => choose(key === status ? "" : key)}>
      <span>{tr(key)}</span>
      <strong data-alert={key === "Overdue"}>{summary(rows, key, today).length}</strong>
    </button>)}</div>;
}

export function WorkOverview({ db, property, today, go }) {
  const rows = db.requests.filter(r => !property || property === r.property);
  const range = { property, ...periods(today)["This month"], to: today };
  const flow = cashFlow(db, range);
  return <>
    {!!rows.length && <article className={s.card}>
      <div className={s.line}><h2><CalendarClock size={18} />{tr("Requests")}</h2>
        <button onClick={() => go("Requests", { property })}>{tr("View all")} <ArrowUpRight size={16}/></button></div>
      <Metrics {...{ rows, today }} choose={status => go("Requests", { property, status })} />
    </article>}
    {db.expenses.some(e => !property || e.property === property) && <article className={s.card}>
      <div className={s.line}><h2><ReceiptText size={18}/>{tr("This month")}</h2>
        <button onClick={() => go("Expenses", range)}>{tr("Expenses")} <ArrowUpRight size={16}/></button></div>
      <div className={s.figures}>{[["Rent received", "rent"], ["Bills", "bills"], ["Paid expenses", "spent"], ["Net cash flow", "net"]].map(([label, key]) =>
        <div key={key}>{tr(label)}<strong>{groupedMoney(flow, key)}</strong></div>)}</div>
    </article>}
  </>;
}

function Filters({ db, names, filters: f, setFilters, requests, today, refresh }) {
  const set = changes => setFilters({ ...f, ...changes });
  const rooms = db.rooms.filter(r => !f.property || f.property === r.property);
  function select(key, label, options, reset = {}) {
    return <label>{tr(label)}<select value={f[key] || ""} onChange={e => set({ ...reset, [key]: e.target.value })}>
      <option value="">{tr("All")}</option>
      {options.map(x => typeof x === "string" ? <option key={x} value={x}>{tr(x)}</option> :
        <option key={x.id} value={x.id}>{names[x.id]}</option>)}
    </select></label>;
  }
  return <article className={s.filters}>
    {select("property", "Property", db.properties, { room: "", agreement: "" })}
    {select("room", "Room", rooms, { agreement: "" })}
    {requests && select("tenant", "Tenant", db.tenants, { agreement: "" })}
    {select("category", "Category", categories)}
    {requests ? select("status", "Status", ["Open", "Overdue", "Due soon", "Deadlines", ...statuses]) : <>
      <label>{tr("From")}<input type="date" value={f.from || ""} max={f.to || undefined} onChange={e => set({ from: e.target.value })}/></label>
      <label>{tr("Through")}<input type="date" min={f.from || undefined} value={f.to || ""} onChange={e => set({ to: e.target.value })}/></label>
      <button onClick={() => set(periods(today)["This month"])}>{tr("This month")}</button>
    </>}
    {f.agreement && <strong>{names[f.agreement]}</strong>}
    <button onClick={() => setFilters({})}>{tr("Clear filters")}</button>
    {requests && refresh && <button onClick={refresh}>{tr("Refresh")}</button>}
  </article>;
}

function Expense({ e, db, names, open, go }) {
  const bill = activeBill(db, e);
  const source = db.requests.find(r => r.id === e.request);
  return <div className={s.expense}>
    <div className={s.line}><strong>{e.title}</strong><strong>{money(e.amount, e.currency)}</strong></div>
    <p>{[names[e.room || e.property], tr(e.category), e.supplier, date(e.incurred)].filter(Boolean).join(" · ")}</p>
    <p>{tr(e.direct ? "Tenant pays supplier directly" : e.responsibility)} · {e.paid ? tr("Paid") + " " + date(e.paid) : tr("Unpaid")}
      {!!e.share && !e.direct && <> · {tr("Tenant share")} {money(e.share, e.currency)} {names[e.tenant]}</>}</p>
    {e.description && <p>{e.description}</p>}
    <Photos item={{ ...e, name: e.title }} />
    <div className={s.actions}>
      <button onClick={() => open("Expense", e)}>{tr("Edit expense")}</button>
      {source && <button onClick={() => go("Requests", { id: source.id })}>{tr("Request")} · {source.title}</button>}
      {!source && e.room && !e.agreement && !e.inventoryItem && ["Purchase", "Replacement"].includes(e.category) &&
        <button onClick={() => open("Add to inventory", e)}>{tr("Add to inventory")}</button>}
      {bill ? <button onClick={() => go("Bills", { property: bill.property, agreement: bill.shares[0].agreement, bill: bill.id })}>{tr("View bill")}</button>
        : !!e.share && !e.direct && <button onClick={() => open("Reimbursement", e)}>{tr("Create tenant bill")}</button>}
    </div>
  </div>;
}

function Request({ r, db, names, today, open, go }) {
  const costs = db.expenses.filter(e => e.request === r.id);
  const total = sum(costs);
  const due = deadline(r, today);
  const a = db.agreements.find(a => a.id === r.agreement);
  const canAdd = r.room && !r.inventoryItem && ["Purchase", "Replacement"].includes(r.category) &&
    (!a || (!a.cancelled && (!a.end || a.end >= today) && !a.inventory?.some(i => i.check)));
  return <article className={s.card}>
    <div className={s.line}><h2><Wrench size={18}/>{r.title}</h2><span className={s.badge} data-closed={!isOpen(r)}>{tr(r.status)}</span></div>
    <p>{[names[r.room || r.property], names[r.tenant] || r.contact, tr(r.stage), tr(r.category)].filter(Boolean).join(" · ")}</p>
    <p>{tr(r.priority)}{r.assignee && " · " + r.assignee}
      {r.due && <strong data-alert={due === "Overdue"}> · {tr(due || "Due")} {date(r.due)}</strong>}
      {waiting(r) && <strong> · {tr("Conditional on renting")}</strong>}</p>
    {r.description && <p className={s.description}>{r.description}</p>}
    <Photos item={{ ...r, name: r.title }} />
    <div className={s.figures}>
      <div>{tr("Responsible party")}<strong>{tr(r.responsibility)}</strong></div>
      {r.estimate != null && <div>{tr("Estimated cost")}<strong>{money(r.estimate, r.currency)}</strong></div>}
      <div>{tr("Actual cost")}<strong>{money(total, r.currency)}</strong></div>
      {r.estimate != null && total > r.estimate && <div>{tr("Over budget")}<strong data-alert>{money(total - r.estimate, r.currency)}</strong></div>}
    </div>
    <div className={s.actions}>
      <button onClick={() => open("Request", r)}>{tr("Edit request")}</button>
      <button onClick={() => open("Expense", {}, { request: r.id })}><Plus size={15}/>{tr("Add expense")}</button>
      {canAdd && <button onClick={() => open("Add to inventory", r)}>{tr("Add to inventory")}</button>}
    </div>
    {!!costs.length && <details><summary>{tr("Expenses")} ({costs.length})</summary>
      {costs.map(e => <Expense key={e.id} {...{ db, names, open, go, e }}/>)}</details>}
    <details><summary>{tr("Timeline")} ({r.timeline.length})</summary>
      {r.timeline.slice().reverse().map((entry, i) => <div className={s.event} key={i}>
        <small>{new Date(entry.at).toLocaleString(locale())}</small>
        <div>{tr(entry.action)} · {tr(entry.status)}{entry.amount && " · " + money(entry.amount, r.currency)}
          {!!entry.photos && " · " + tr("Photos") + " " + entry.photos}</div>
        {entry.note && <p>{entry.note}</p>}
      </div>)}</details>
  </article>;
}

function Report({ db, filters, names }) {
  const flow = cashFlow(db, filters);
  const costs = flow.flatMap(row => row.expenses);
  return <article className={s.card}>
    <h2>{tr("Net cash flow")}</h2>
    <p>{tr("Rent and bills received minus expenses paid by the landlord. Deposits are excluded.")}</p>
    <div className={s.comparison}>
      {flow.map(row => <div key={row.property}>
        <div className={s.line}><strong>{names[row.property]}</strong><strong data-alert={row.net < 0}>{money(row.net, row.currency)}</strong></div>
        <div className={s.figures}>
          <div>{tr("Rent received")}<strong>{money(row.rent, row.currency)}</strong></div>
          <div>{tr("Bills")}<strong>{money(row.bills, row.currency)}</strong></div>
          <div>{tr("Paid expenses")}<strong>{money(row.spent, row.currency)}</strong></div>
        </div>
      </div>)}
    </div>
    {!!costs.length && <details open><summary>{tr("Paid expenses")} · {groupedMoney(costs)}</summary>
      {categories.map(key => {
        const part = costs.filter(e => e.category === key);
        return part.length ? <div key={key} className={s.line} data-selected={key === filters.category}>
          {tr(key)}<strong>{groupedMoney(part)}</strong></div> : null;
      })}</details>}
  </article>;
}

export default function Work({ page, db, names, filters, setFilters, open, go, today, download, refresh }) {
  const requests = page === "Requests";
  const scope = db.requests.filter(r => matchesWork(r, filters) && (!filters.id || filters.id === r.id));
  const rows = summary(scope, filters.status, today).sort((a, b) =>
    Number(isOpen(b)) - Number(isOpen(a)) || (a.due || "z").localeCompare(b.due || "z") || b.created - a.created);
  const expenses = db.expenses.filter(e => matchesWork(e, filters) && (!filters.from || (e.paid || e.incurred) >= filters.from)
    && (!filters.to || (e.paid || e.incurred) <= filters.to)).sort((a, b) => (b.paid || b.incurred).localeCompare(a.paid || a.incurred));
  const props = { db, names, open, go, today };
  function exportExpenses() {
    download([["Property", "Room", "Title", "Category", "Supplier", "Expense date", "Payment date", "Currency", "Amount", "Tenant share", "Tenant pays supplier directly"].map(k => tr(k)),
      ...expenses.map(e => [names[e.property], names[e.room], e.title, tr(e.category), e.supplier, e.incurred, e.paid, e.currency,
        decimal(e.amount, e.currency), decimal(e.share, e.currency), tr(e.direct ? "Yes" : "No")])], "expenses.csv");
  }
  if (!db.properties.length) return <article className={s.card}><button onClick={() => open("Property", {})}>{tr("Add property")}</button></article>;
  return <>
    {requests && <Metrics rows={scope} status={filters.status} today={today} choose={status => setFilters({ ...filters, status })}/>}
    <Filters {...{ db, names, filters, setFilters, requests, today, refresh }} />
    {requests ? rows.length ? rows.map(r => <Request key={r.id} r={r} {...props}/>) :
      <p className="empty">{tr("No requests to show.")}</p> : <>
      <Report {...{ db, names, filters }}/>
      <article className={s.card}>
        <div className={s.line}><h2>{tr("Expenses")} ({expenses.length})</h2>
          <button disabled={!expenses.length} onClick={exportExpenses}>{tr("Export CSV")}</button></div>
        <p>{tr("Filter expenses by payment date, or expense date for unpaid items. Category filters only this list.")}</p>
        {!!expenses.length && <strong>{tr("Total")} · {groupedMoney(expenses)}</strong>}
        {expenses.map(e => <Expense key={e.id} e={e} {...props}/>)}
      </article>
    </>}
  </>;
}
