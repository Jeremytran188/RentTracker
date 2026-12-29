import { useState } from "react";
import { CalendarClock, Plus, ArrowUpRight, Wrench, ReceiptText, Repeat } from "lucide-react";
import { tr, calendarDate as date, locale } from "./i18n.mjs";
import { sum } from "./ledger.mjs";
import { money, groupedMoney, decimal } from "./currency.mjs";
import { periods } from "./report-data.mjs";
import { Photos } from "./handover.jsx";
import { landlordCost } from "./cash-flow.mjs";
import { categories, expenseCategories, statuses, matchesWork, isOpen, waiting, deadline, activeBill,
  expenseStatus, expenseTotals, matchesExpense, repeatsDue, repeatDefaults, changeRepeat } from "./work.mjs";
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
  // Counts only, because amounts here could be in a different currency from the rest of the dashboard.
  const { unpaid } = expenseTotals(db.expenses.filter(e => !property || property === e.property));
  const invoices = status => unpaid.filter(e => expenseStatus(e, today) === status).length;
  const costs = [["Overdue", invoices("Overdue"), { status: "Overdue" }], ["Due soon", invoices("Due soon"), { status: "Due soon" }],
    ["Repeating, to record", repeatsDue(db, today, property).length, {}]];
  return <>
    {!!rows.length && <article className={s.card}>
      <div className={s.line}><h2><CalendarClock size={18} />{tr("Requests")}</h2>
        <button onClick={() => go("Requests", { property })}>{tr("View all")} <ArrowUpRight size={16}/></button></div>
      <Metrics {...{ rows, today }} choose={status => go("Requests", { property, status })} />
    </article>}
    {costs.some(([, count]) => count) && <article className={s.card}>
      <div className={s.line}><h2><ReceiptText size={18}/>{tr("Expenses to handle")}</h2>
        <button onClick={() => go("Expenses", { property })}>{tr("Expenses")} <ArrowUpRight size={16}/></button></div>
      <div className={s.metrics}>{costs.map(([label, count, filter]) =>
        <button key={label} onClick={() => go("Expenses", { property, ...filter })}>
          <span>{tr(label)}</span><strong data-alert={label === "Overdue" && count > 0}>{count}</strong>
        </button>)}</div>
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
    {select("category", "Category", requests ? categories : expenseCategories)}
    {requests ? select("status", "Status", ["Open", "Overdue", "Due soon", "Deadlines", ...statuses]) : <>
      {select("status", "Payment status", ["Paid", "Unpaid", "Overdue", "Due soon", "Voided"])}
      <label>{tr("From")}<input type="date" value={f.from || ""} max={f.to || undefined} onChange={e => set({ from: e.target.value })}/></label>
      <label>{tr("Through")}<input type="date" min={f.from || undefined} value={f.to || ""} onChange={e => set({ to: e.target.value })}/></label>
      <button onClick={() => set(periods(today)["This month"])}>{tr("This month")}</button>
    </>}
    {f.agreement && <strong>{names[f.agreement]}</strong>}
    <button onClick={() => setFilters({})}>{tr("Clear filters")}</button>
    {requests && refresh && <button onClick={refresh}>{tr("Refresh")}</button>}
  </article>;
}

const historyLabels = { title: "Title", amount: "Amount", share: "Tenant share", paid: "Payment date", due: "Due date",
  incurred: "Expense date", category: "Category", supplier: "Supplier", responsibility: "Responsible party",
  direct: "Tenant pays supplier directly", property: "Property", room: "Room", tenant: "Tenant", agreement: "Agreement",
  repeat: "Repeats", description: "Description", photos: "Receipts" };
function ExpenseHistory({ e, names, actor }) {
  if (!e.history?.length) return null;
  const show = (key, value) => !value ? "—" : ["paid", "due", "incurred"].includes(key) ? date(value)
    : ["property", "room", "tenant", "agreement"].includes(key) ? names[value] || value
    : key === "direct" ? tr("Yes") : ["category", "responsibility", "repeat"].includes(key) ? tr(value) : value;
  return <details><summary>{tr("Change history")} ({e.history.length})</summary>
    {e.history.toReversed().map(({ at, action, actor: by, changes = [] }, i) => <div key={i} className={s.event}>
      <small>{new Date(at).toLocaleString(locale())} · {by === actor ? tr("You") : by}</small>
      <div>{tr(action)}</div>
      {changes.map(([key, from, to]) => <p key={key}>{tr(historyLabels[key])}
        {(from || to) && <>: {show(key, from)} → <strong>{show(key, to)}</strong></>}</p>)}
    </div>)}
  </details>;
}

function Expense({ e, db, names, today, open, go, actor }) {
  const status = expenseStatus(e, today);
  const provided = e.bill && db.bills.find(b => b.id === e.bill);
  const bill = provided || activeBill(db, e);
  const viewBill = () => go("Bills", { property: bill.property, bill: bill.id, ...(!provided && { agreement: bill.shares[0].agreement }) });
  const source = db.requests.find(r => r.id === e.request);
  return <div className={s.expense}>
    <div className={s.line}><strong>{e.title} {["Overdue", "Due soon", "Voided"].includes(status) &&
      <span className={s.badge} data-late={status === "Overdue"} data-closed={!!e.voided}>{tr(status)}</span>}</strong>
      <strong>{money(e.amount, e.currency)}</strong></div>
    <p>{[names[e.room || e.property], tr(e.category), e.supplier, date(e.incurred)].filter(Boolean).join(" · ")}</p>
    <p>{tr(e.direct ? "Tenant pays supplier directly" : e.responsibility)} · {e.paid ? tr("Paid") + " " + date(e.paid) : tr("Unpaid")}
      {!e.paid && e.due && " · " + tr("Due") + " " + date(e.due)}{e.repeat && " · " + tr(e.repeat)}
      {!!e.share && !e.direct && <> · {tr("Tenant share")} {money(e.share, e.currency)} {names[e.tenant]}</>}</p>
    {provided && <p>{tr("Provider invoice for a bill split between tenants.")}</p>}
    {e.description && <p>{e.description}</p>}
    {e.voided && <p>{tr("Voided")} {date(e.voidDate)} · {e.voided}</p>}
    <Photos item={{ ...e, name: e.title }} />
    <div className={s.actions}>
      {!e.voided && <button onClick={() => open("Expense", e)}>{tr("Edit expense")}</button>}
      {source && <button onClick={() => go("Requests", { id: source.id })}>{tr("Request")} · {source.title}</button>}
      {!e.voided && !source && e.room && !e.agreement && !e.inventoryItem && ["Purchase", "Replacement"].includes(e.category) &&
        <button onClick={() => open("Add to inventory", e)}>{tr("Add to inventory")}</button>}
      {bill ? <button onClick={viewBill}>{tr("View bill")}</button>
        : !e.voided && !!e.share && !e.direct && <button onClick={() => open("Reimbursement", e)}>{tr("Create tenant bill")}</button>}
      {!e.voided && <button onClick={() => open("Void expense", e)}>{tr("Void expense")}</button>}
    </div>
    <ExpenseHistory {...{ e, names, actor }} />
  </div>;
}

function Request({ r, db, names, today, open, go, actor }) {
  const costs = db.expenses.filter(e => e.request === r.id);
  const total = sum(costs.filter(e => !e.voided));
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
      {costs.map(e => <Expense key={e.id} {...{ db, names, today, open, go, actor, e }}/>)}</details>}
    <details><summary>{tr("Timeline")} ({r.timeline.length})</summary>
      {r.timeline.slice().reverse().map((entry, i) => <div className={s.event} key={i}>
        <small>{new Date(entry.at).toLocaleString(locale())}</small>
        <div>{tr(entry.action)} · {tr(entry.status)}{entry.amount && " · " + money(entry.amount, r.currency)}
          {!!entry.photos && " · " + tr("Photos") + " " + entry.photos}</div>
        {entry.note && <p>{entry.note}</p>}
      </div>)}</details>
  </article>;
}

function Repeating({ rows, db, names, today, open, change, actor }) {
  const [busy, setBusy] = useState(false);
  async function apply(expense, patch) {
    setBusy(true);
    await change(changeRepeat(db, expense, patch, actor));
    setBusy(false);
  }
  return <article className={s.card}>
    <h2><Repeat size={18}/>{tr("Repeating expenses to record")}</h2>
    <p>{tr("Record each one after you check the amount. Nothing is added automatically.")}</p>
    {rows.map(row => <div key={row.expense.id} className={s.expense}>
      <div className={s.line}><strong>{row.expense.title}</strong><strong>{money(row.expense.amount, row.expense.currency)}</strong></div>
      <p>{names[row.expense.room || row.expense.property]} · {tr(row.expense.repeat)} · {tr("Expected")} {date(row.next)}</p>
      <div className={s.actions}>
        <button disabled={busy} onClick={() => open("Expense", {}, { prefill: repeatDefaults(db, row, today) })}>{tr("Record expense")}</button>
        <button disabled={busy} onClick={() => apply(row.expense, { skipped: row.next })}>{tr("Skip once")}</button>
        <button disabled={busy} onClick={() => apply(row.expense, { repeat: "" })}>{tr("Stop repeating")}</button>
      </div>
    </div>)}
  </article>;
}

export default function Work({ page, db, names, filters, setFilters, open, go, today, download, refresh, change, actor }) {
  const requests = page === "Requests";
  const scope = db.requests.filter(r => matchesWork(r, filters) && (!filters.id || filters.id === r.id));
  const rows = summary(scope, filters.status, today).sort((a, b) =>
    Number(isOpen(b)) - Number(isOpen(a)) || (a.due || "z").localeCompare(b.due || "z") || b.created - a.created);
  const expenses = db.expenses.filter(e => matchesWork(e, filters) && matchesExpense(e, filters.status, today) && (!filters.id || filters.id === e.id) && (!filters.from || (e.paid || e.incurred) >= filters.from)
    && (!filters.to || (e.paid || e.incurred) <= filters.to)).sort((a, b) => (b.paid || b.incurred).localeCompare(a.paid || a.incurred));
  const props = { db, names, open, go, today, actor };
  const { paid, unpaid, direct } = expenseTotals(expenses);
  const repeating = repeatsDue(db, today, filters.property);
  // The report's own default is this month, so only pass dates that are set here.
  const { property, room, from, to } = filters;
  const report = { tab: "Income", property, room, ...((from || to) && { from: from || "", to: to || "" }) };
  function exportExpenses() {
    download([["Property", "Room", "Title", "Category", "Supplier", "Expense date", "Payment date", "Due date", "Payment status", "Currency", "Amount", "Cash movement", "Tenant share", "Tenant pays supplier directly", "Voided reason"].map(k => tr(k)),
      ...expenses.map(e => [names[e.property], names[e.room], e.title, tr(e.category), e.supplier, e.incurred, e.paid, e.due, tr(expenseStatus(e, today)), e.currency,
        decimal(e.amount, e.currency), decimal(landlordCost(e) ? -e.amount : 0, e.currency), decimal(e.share, e.currency),
        tr(e.direct ? "Yes" : "No"), e.voided])], "expenses.csv");
  }
  if (!db.properties.length) return <article className={s.card}><button onClick={() => open("Property", {})}>{tr("Add property")}</button></article>;
  return <>
    {requests && <Metrics rows={scope} status={filters.status} today={today} choose={status => setFilters({ ...filters, status })}/>}
    <Filters {...{ db, names, filters, setFilters, requests, today, refresh }} />
    {requests ? rows.length ? rows.map(r => <Request key={r.id} r={r} {...props}/>) :
      <p className="empty">{tr("No requests to show.")}</p> : <>
      {!!repeating.length && <Repeating rows={repeating} {...props} change={change} />}
      <article className={s.card}>
        <div className={s.line}><h2>{tr("Expenses")} ({expenses.length})</h2>
          <button disabled={!expenses.length} onClick={exportExpenses}>{tr("Export CSV")}</button></div>
        <p>{tr("Dates use the payment date, or the expense date for unpaid items. Voided expenses are not counted.")}</p>
        {!!expenses.length && <div className={s.figures}>
          <div>{tr("Paid by landlord")}<strong>{groupedMoney(paid)}</strong></div>
          <div>{tr("Unpaid")}<strong>{groupedMoney(unpaid)}</strong></div>
          {!!direct.length && <div>{tr("Tenants pay directly")}<strong>{groupedMoney(direct)}</strong></div>}
        </div>}
        {!!db.agreements.length && <button className="link" onClick={() => go("Dashboard", report)}>{tr("View income & expenses")} <ArrowUpRight size={15}/></button>}
        {expenses.map(e => <Expense key={e.id} e={e} {...props}/>)}
      </article>
    </>}
  </>;
}
