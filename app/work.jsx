import { useState } from "react";
import { CalendarClock, Check, Plus, RotateCcw, ArrowUpRight, Wrench, ReceiptText, Repeat, ShoppingCart,
  Hammer, Brush, Shield, FileText, ClipboardList, Package } from "lucide-react";
import { tr, calendarDate as date, locale } from "./i18n.mjs";
import { add, sum } from "./ledger.mjs";
import { money, groupedMoney, decimal, scale } from "./currency.mjs";
import { periods } from "./report-data.mjs";
import { Photos } from "./handover.jsx";
import { Actions } from "./properties";
import { ButtonTip } from "./onboarding";
import { landlordCost } from "./cash-flow.mjs";
import { categories, expenseCategories, statusLabel, matchesWork, sortRequests, isOpen, waiting, deadline, dueLabel, requestLabel, activeBill,
  expenseStatus, expenseTotals, matchesExpense, sortExpenses, payment, tenantCharges, rentals, toBill, unpaidInvoice, canSplit, repeatsDue, repeatDefaults, changeRepeat, requestDate, requestTimeline } from "./work.mjs";
import s from "./work.module.css";

function summary(rows, status, today) {
  return rows.filter(r => !status || (status === "Open" ? isOpen(r) :
    status === "Deadlines" ? deadline(r, today) : r.status === status || deadline(r, today) === status));
}

function Metrics({ rows, status, today, choose }) {
  return <div className={s.metrics}>{["Open", "Overdue", "Due soon", "Completed"].map(key => {
    const count = summary(rows, key, today).length;
    return <button key={key} aria-pressed={status === key} onClick={() => choose(key === status ? "" : key)}>
      <span>{tr(requestLabel(key))}</span>
      <strong data-alert={key === "Overdue" && count > 0}>{count}</strong>
    </button>;
  })}</div>;
}

// What the landlord has to act on. Rent and bills that tenants owe are in the amounts above, so they aren't repeated here.
// Each count opens a list with the same number of records.
export function NeedsAttention({ db, property, today, go }) {
  const here = row => !property || property === row.property;
  const requests = db.requests.filter(here), expenses = db.expenses.filter(here);
  const invoices = expenses.filter(unpaidInvoice);
  const late = invoices.filter(e => e.due && e.due < today).length;
  const soon = invoices.some(e => e.due && e.due <= add(today, 7));
  const request = (label, status, tone) => [label, summary(requests, status, today).length, "Requests", { status }, tone];
  const items = [
    request("Overdue requests", "Overdue", "late"),
    request("Requests due soon", "Due soon", "soon"),
    ["Unpaid invoices", invoices.length, "Expenses", { status: "Unpaid invoices" }, late ? "late" : soon ? "soon" : ""],
    ["To bill tenant", expenses.filter(e => toBill(db, e)).length, "Expenses", { status: "To bill tenant" }],
    ["Repeating, to record", repeatsDue(db, today, property).length, "Expenses", {}],
    request("All open requests", "Open"),
  ].filter(([, count]) => count);
  return !!items.length && <article className={s.attention}>
    <h2>{tr("Needs attention")}</h2>
    {items.map(([label, count, page, filters, tone]) =>
      <button key={label} data-tone={tone || undefined} onClick={() => go(page, { property, ...filters })}>
        <span>{tr(label)}{label === "Unpaid invoices" && late > 0 && " · " + tr("{{count}} overdue", { count: late })}</span>
        <b>{count}</b>
      </button>)}
  </article>;
}

function Filters({ db, names, filters: f, setFilters, requests, today }) {
  const set = changes => setFilters({ ...f, ...changes });
  const rooms = db.rooms.filter(r => !f.property || f.property === r.property);
  function select(key, label, options, reset = {}) {
    return <label>{tr(label)}<select value={f[key] || ""} onChange={e => set({ ...reset, [key]: e.target.value })}>
      <option value="">{tr("All")}</option>
      {options.map(x => typeof x === "string" ? <option key={x} value={x}>{tr(requests ? requestLabel(x) : x)}</option> :
        <option key={x.id} value={x.id}>{names[x.id]}</option>)}
    </select></label>;
  }
  if (f.id) return <article className={s.card}>
    <div className={s.line}><strong>{tr(requests ? "Showing one request" : "Showing one expense")}</strong>
      <button onClick={() => setFilters({})}>{tr("View all")}</button></div>
  </article>;
  return <article className={s.filters}>
    {select("property", "Property", db.properties, { room: "", agreement: "" })}
    {select("room", "Room", rooms, { agreement: "" })}
    {requests && select("tenant", "Tenant", db.tenants, { agreement: "" })}
    {select("category", "Category", requests ? categories : expenseCategories)}
    {requests ? select("status", "Status", ["Open", "Overdue", "Due soon", "Deadlines", "Completed",
      ...["Declined", "Cancelled"].filter(status => db.requests.some(r => r.status === status))]) : <>
      {select("status", "Payment status", ["Paid by landlord", "Paid by tenant", "Unpaid", "Unpaid invoices", "Overdue", "Due soon", "To bill tenant", "Voided"])}
      <label>{tr("From")}<input type="date" aria-describedby="expense-dates" value={f.from || ""} max={f.to || undefined} onChange={e => set({ from: e.target.value })}/></label>
      <label>{tr("Through")}<input type="date" aria-describedby="expense-dates" min={f.from || undefined} value={f.to || ""} onChange={e => set({ to: e.target.value })}/></label>
      <button onClick={() => set(periods(today)["This month"])}>{tr("This month")}</button>
    </>}
    {requests && <label>{tr("Sort by")}<select value={f.sort || ""} onChange={e => set({ sort: e.target.value })}>
      <option value="">{tr("Work due date")}</option>
      <option value="Priority">{tr("Priority")}</option>
      <option value="Newest">{tr("Newest first")}</option>
    </select></label>}
    {f.agreement && <strong>{names[f.agreement]}</strong>}
    <button onClick={() => setFilters({ sort: f.sort })}>{tr("Clear filters")}</button>
    {!requests && <p id="expense-dates">{tr("Dates use the payment date, or the expense date for unpaid items.")}</p>}
  </article>;
}

// Costs no longer have an expense date to edit, but older changes to it are still in their history.
const historyLabels = { title: "Title", amount: "Amount", share: "Tenant share", paid: "Payment date", date: "Request date", due: "Due date",
  incurred: "Expense date", category: "Category", supplier: "Supplier", responsibility: "Who pays",
  direct: "Tenant pays supplier directly", property: "Property", room: "Room", tenant: "Tenant", agreement: "Agreement",
  request: "Request", repeat: "Repeats", priority: "Priority", assignee: "Assigned to", description: "Description", photos: "Receipts" };
// Changes store an amount with its own currency, such as "8.99 USD", because moving a cost can change it.
function loggedMoney(value) {
  const [amount, currency] = value.split(" ");
  return money(amount * scale(currency), currency);
}
function Timeline({ rows, title, currency, requests, names, actor }) {
  const show = (key, value) => !value ? "—" : ["paid", "date", "due", "incurred"].includes(key) ? date(value)
    : ["amount", "share"].includes(key) ? loggedMoney(value)
    : ["property", "room", "tenant", "agreement"].includes(key) ? names[value] || value
    : key === "request" ? requests.find(r => r.id === value)?.title || value
    : key === "direct" ? tr("Yes") : ["category", "responsibility", "repeat", "priority"].includes(key) ? tr(value) : value;
  return <details><summary>{tr("Change history")} ({rows.length})</summary>
    {rows.toReversed().map(({ at, action, actor: by, status, cost, amount, photos, note, changes = [] }, i) => <div key={i} className={s.event}>
      <small>{new Date(at).toLocaleString(locale())}{by && <> · {by === actor ? tr("You") : by}</>}</small>
      <div>{tr(action)}{action === "Status changed" && " · " + tr(status)}{cost && cost !== title && " · " + cost}
        {amount && " · " + money(amount, currency)}{!!photos && " · " + tr("Photos") + " " + photos}</div>
      {note && <p>{note}</p>}
      {changes.map(([key, from, to]) => <p key={key}>{tr(!title || cost ? historyLabels[key] : key === "photos" ? "Photos" : requestLabel(historyLabels[key]))}
        {(from || to) && <>: {show(key, from)} → <strong>{show(key, to)}</strong></>}</p>)}
    </div>)}
  </details>;
}

// The item goes on one room's list, so the button names that room.
function inventoryLabel(room, names) {
  return tr("Add to {{room}} inventory", { room: room.wholeProperty ? names[room.property] : room.name });
}

// One line for a cost inside a request. Nothing to say when the landlord paid, because the payer already shows.
function paymentStatus(e, status, { due, partial }, today) {
  if (status === "Paid by landlord") return "";
  if (status === "Paid by tenant") return tr(status) + (e.direct ? " " + date(e.paid) : "");
  if (e.voided) return tr(status);
  return joined([tr(partial ? "Partially paid" : "Unpaid"), due === today ? tr("Due today")
    : due && tr(status === "Unpaid" ? "Due" : status) + " " + date(due)]);
}
const joined = parts => parts.filter(Boolean).join(" · ");

// Everyone on the bill has a share of their own. A share without a bill is owed by the tenant on the cost.
function tenantShares(e, db, names, charges) {
  if (e.voided || !e.share || e.direct) return [];
  const billed = tenantCharges(e, charges);
  return (billed.length ? billed : [{ id: e.id, amount: e.share, left: e.share }]).map(c => ({ ...c,
    name: names[c.agreement ? db.agreements.find(a => a.id === c.agreement).tenant : e.tenant] || tr("Tenant") }));
}

// Who paid the supplier. The landlord has usually paid the full amount by the time a tenant's share is due.
function supplierPayment(e, names, dueDate) {
  if (e.voided) return joined([tr(e.direct ? "Tenant pays supplier directly" : payers[e.responsibility]),
    !!e.share && !e.direct && [tr("Tenant share"), money(e.share, e.currency), names[e.tenant]].filter(Boolean).join(" ")]);
  if (e.direct) return joined([tr("Tenant pays supplier directly"),
    e.paid ? tr("Paid by tenant") + " " + date(e.paid) : joined([tr("Unpaid"), dueDate(e.due)])]);
  return e.paid ? tr("Landlord paid {{date}}", { date: date(e.paid) }) : joined([tr("Landlord hasn’t paid yet"), dueDate(e.due)]);
}

function Expense({ e, db, charges, names, today, open, go, actor, nested, payer }) {
  const status = expenseStatus(e, today, charges);
  const { due } = payment(e, charges);
  const paying = nested && paymentStatus(e, status, payment(e, charges), today);
  const share = !!e.share && !e.direct && tr("Tenant share") + " " + money(e.share, e.currency);
  const shares = tenantShares(e, db, names, charges);
  const owing = shares.filter(c => c.left);
  const unbilled = toBill(db, e);
  const provided = e.bill && db.bills.find(b => b.id === e.bill);
  const bill = provided || activeBill(db, e);
  const viewBill = () => go("Bills", { property: bill.property, bill: bill.id, ...(!provided && { agreement: bill.shares[0].agreement }) });
  const source = db.requests.find(r => r.id === e.request);
  const room = db.rooms.find(r => r.id === e.room);
  // The day the list is sorted by, for expenses that don't show a payment date.
  const listed = (e.voided || !e.paid) && date(e.paid || e.incurred);
  const facts = joined([!nested && names[e.room || e.property], tr(e.category), e.supplier, listed, e.repeat && tr(e.repeat),
    !nested && source && source.title !== e.title && tr("Request") + ": " + source.title]);
  // The badge beside the title already says when that date is today.
  const dueDate = day => day && (nested || day !== today || day !== due) && tr("Due") + " " + date(day);
  const record = c => open("Payment", {}, { agreement: c.agreement, kind: c.type, target: c.id, amount: c.left / scale(c.currency) });
  const extra = <>
    {provided && !e.share && <p>{tr("Provider invoice for a bill split between tenants.")}</p>}
    {e.description && <p>{e.description}</p>}
    {e.voided && <p>{tr("Voided")} {date(e.voidDate)} · {e.voided}</p>}
  </>;
  const actions = <>
    {!e.voided && <button onClick={() => open("Expense", e)}>{tr("Edit expense")}</button>}
    {source && !nested && <button onClick={() => go("Requests", { id: source.id })}>{tr("View request")}</button>}
    {!e.voided && !source && room && !e.agreement && !e.inventoryItem && ["Purchase", "Replacement"].includes(e.category) &&
      <button onClick={() => open("Add to inventory", e)}>{inventoryLabel(room, names)}</button>}
    {bill ? <button onClick={viewBill}>{provided ? tr("View bill") : tr("View tenant’s bill")}</button>
      : unbilled ? nested && <button onClick={() => open("Reimbursement", e)}>{tr("Create tenant bill")}</button>
      : canSplit(db, e) && <button onClick={() => open("Expense", e, { split: true })}>{tr("Split cost")}</button>}
    {!e.voided && <button className={s.void} onClick={() => open("Void expense", e)}>{tr("Void expense")}</button>}
  </>;
  // A linked cost is part of its request's timeline. On its own, it has nothing to show until it changes.
  const history = !source && e.history?.some(h => h.action !== "Created") &&
    <Timeline rows={e.history} requests={db.requests} {...{ names, actor }}/>;
  const owes = c => c.left < c.amount
    ? tr("{{name}} owes {{amount}} of {{total}}", { name: c.name, amount: money(c.left, e.currency), total: money(c.amount, e.currency) })
    : tr("{{name}} owes {{amount}}", { name: c.name, amount: money(c.left, e.currency) });
  const settled = c => <p key={c.id}>{tr("{{name}} paid {{amount}}", { name: c.name, amount: money(c.amount, e.currency) })}</p>;
  if (nested) return <details className={s.cost} data-voided={!!e.voided}>
    <summary><span className={s.line}>
      <span>{joined([e.title, payer, !e.voided && e.share < e.amount && share])}{paying && <span data-payment={status}> · {paying}</span>}</span>
      <strong>{money(e.amount, e.currency)}</strong></span></summary>
    <p>{facts}</p>
    <p>{supplierPayment(e, names, dueDate)}</p>
    {shares.map(c => c.left ? <p key={c.id} className={s.owes}>{joined([owes(c), dueDate(due)])}</p> : settled(c))}
    {extra}
    <Photos item={{ ...e, name: e.title }} />
    <div className={s.actions}>{actions}</div>
    {history}
  </details>;
  const badge = e.voided ? "Voided" : unbilled ? "To bill tenant" : ["Overdue", "Due soon"].includes(status) && dueLabel(status, due, today);
  const late = status === "Overdue", soon = status === "Due soon";
  return <div className={s.expense} data-voided={!!e.voided}>
    <div className={s.entry}>
      <div className={s.heading}><strong>{e.title}</strong>
        {badge && <span className={s.badge} data-muted={!!e.voided || unbilled} data-late={late} data-soon={soon}>{tr(badge)}</span>}</div>
      {/* What a tenant still owes comes first, because that is what's left to do. Otherwise it's the cost itself. */}
      <div className={s.sum}>
        <span>{!owing.length ? tr("Total") : owing.length > 1 ? tr("Tenants owe") : tr("{{name}} owes", { name: owing[0].name })}</span>
        <strong data-late={late && !!owing.length} data-soon={soon && !!owing.length}>{money(owing.length ? sum(owing, "left") : e.amount, e.currency)}</strong>
        {!!owing.length && <span className={s.total}>{tr("Total")} <span>{money(e.amount, e.currency)}</span></span>}
      </div>
      <div className={s.info}>
        <p>{joined([facts, supplierPayment(e, names, dueDate)])}</p>
        {/* One full debt is already beside the title, so its line only adds the due date and what to do about it. */}
        {shares.map(c => !c.left ? settled(c) : <div key={c.id} className={s.debt}>
          {joined([(owing.length > 1 || c.left < c.amount) && owes(c), dueDate(due)])}
          {unbilled ? <button onClick={() => open("Reimbursement", e)}>{tr("Create tenant bill")}</button>
            : <button aria-label={joined([tr("Record payment"), c.name, e.title])} onClick={() => record(c)}>{tr("Record payment")}</button>}
        </div>)}
        {extra}
      </div>
      <div className={s.more}>{(!e.voided || source || bill) && <Actions name={e.title}>{actions}</Actions>}</div>
    </div>
    <Photos item={{ ...e, name: e.title }} />
    {history}
  </div>;
}

const icons = { Maintenance: Wrench, Repair: Wrench, Replacement: Wrench, Purchase: ShoppingCart, Improvement: Hammer,
  Cleaning: Brush, Insurance: Shield, Administrative: FileText };
const payers = { Landlord: "Landlord pays", Tenant: "Tenant pays", Shared: "Shared with tenant" };
const several = { Tenant: "Tenants pay", Shared: "Shared with tenants" };
const payerLabel = (db, e) => (e.share && activeBill(db, e)?.shares.length > 1 ? several : payers)[e.responsibility];
function Fact({ label, children }) {
  return <div><dt>{tr(label)}</dt><dd data-empty={!children}>{children || tr("Not set")}</dd></div>;
}

function Request({ r, db, charges, names, today, open, go, actor, setStatus, tip, setTip }) {
  const [busy, setBusy] = useState(false);
  async function mark(e, status) {
    // Another card moves under the pointer, where the second half of a double click would change it too.
    if (e.detail > 1) return;
    if (tip) setTip(null);
    setBusy(true);
    await setStatus(r.id, status);
    setBusy(false);
  }
  const costs = db.expenses.filter(e => e.request === r.id);
  const recorded = costs.filter(e => !e.voided);
  const due = deadline(r, today);
  const a = db.agreements.find(a => a.id === r.agreement);
  const room = db.rooms.find(x => x.id === r.room);
  const canAdd = room && !r.inventoryItem && ["Purchase", "Replacement"].includes(r.category) &&
    (!a || (!a.cancelled && (!a.end || a.end >= today) && !a.inventory?.some(i => i.check)));
  // Each cost has its own payer. The heading names them when they are all the same.
  const paying = new Set(recorded.map(e => payerLabel(db, e)));
  const mixed = paying.size > 1;
  const Icon = icons[r.category] || ClipboardList;
  const pointed = button => tip === button && { "data-tip": true, "aria-describedby": "request-tip" };
  const nextTip = () => setTip({ id: r.id, button: "done" });
  return <article className={s.card}>
    <div className={s.line}>
      <div className={s.title}><h2><Icon size={18}/>{r.title}</h2>
        <span className={s.badge} data-muted={r.status !== "Completed"}>{tr(statusLabel(r))}</span></div>
      <div className={s.buttons}>
        {isOpen(r) ? <button className={s.tinted} {...pointed("done")} disabled={busy} onClick={e => mark(e, "Completed")}><Check size={15}/>{tr("Mark as done")}</button>
          : <button disabled={busy} onClick={e => mark(e, "New")}><RotateCcw size={15}/>{tr("Reopen")}</button>}
        <button aria-label={tr("Edit request")} onClick={() => open("Request", r)}>{tr("Edit")}</button>
      </div></div>
    {tip === "done" && <ButtonTip id="request-tip" action="Got it" next={() => setTip(null)}>
      {tr("When the work is finished, select Mark as done. You can reopen the request later.")}</ButtonTip>}
    <p>{[names[r.room || r.property], names[r.tenant] || r.contact, !r.agreement && tr(r.stage),
      tr("Requested {{date}}", { date: date(requestDate(r)) })].filter(Boolean).join(" · ")}
      {waiting(r) && <strong> · {tr("Conditional on renting")}</strong>}</p>
    <dl className={s.facts}>
      <Fact label="Category">{tr(r.category)}</Fact>
      <Fact label="Priority">{r.priority && <span data-priority={r.priority}>{tr(r.priority)}</span>}</Fact>
      <Fact label="Assigned to">{r.assignee}</Fact>
      <Fact label="Work due date">{r.due && <span data-alert={due === "Overdue"}>{due && tr(requestLabel(dueLabel(due, r.due, today))) + " · "}{date(r.due)}</span>}</Fact>
    </dl>
    {r.description && <p className={s.description}>{r.description}</p>}
    <Photos item={{ ...r, name: r.title }} />
    <section className={s.costs}>
      <div className={s.line}>
        <h3>{tr("Costs")}{paying.size === 1 && <span> · {tr([...paying][0])}</span>}</h3>
        <button {...pointed("cost")} onClick={() => {
          if (tip) nextTip();
          open("Expense", {}, { request: r.id });
        }}><Plus size={15}/>{tr("Add cost")}</button>
      </div>
      {tip === "cost" && <ButtonTip id="request-tip" action="Continue" next={nextTip}>
        {tr("When you know the price, select Add cost and choose who pays.")}</ButtonTip>}
      <div className={s.rows}>
        {costs.map(e => <Expense key={e.id} nested payer={mixed && tr(payerLabel(db, e))} {...{ db, charges, names, today, open, go, actor, e }}/>)}
        {!recorded.length ? <p>{tr("Not recorded yet")}</p> : costs.length > 1 &&
          <div className={s.line}><strong>{tr("Total")}</strong><strong>{money(sum(recorded), r.currency)}</strong></div>}
      </div>
    </section>
    <div className={s.footer}>
      <Timeline rows={requestTimeline(db, r)} title={r.title} currency={r.currency} requests={db.requests} {...{ names, actor }}/>
      {canAdd && <button onClick={() => open("Add to inventory", r)}><Package size={15}/>{inventoryLabel(room, names)}</button>}
    </div>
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

export default function Work({ page, db, charges, names, filters, setFilters, open, go, today, download, change, setStatus, actor, tip, setTip }) {
  const requests = page === "Requests";
  const scope = db.requests.filter(r => matchesWork(r, filters) && (!filters.id || filters.id === r.id));
  const rows = sortRequests(summary(scope, filters.status, today), filters.sort);
  const expenses = sortExpenses(db.expenses.filter(e => matchesWork(e, filters) && matchesExpense(db, e, filters.status, today, charges) && (!filters.id || filters.id === e.id) && (!filters.from || (e.paid || e.incurred) >= filters.from)
    && (!filters.to || (e.paid || e.incurred) <= filters.to)), filters.sort, charges);
  const props = { db, charges, names, open, go, today, actor };
  const { paid, owed, unpaid, direct } = expenseTotals(expenses, charges);
  const voided = expenses.filter(e => e.voided).length;
  const repeating = repeatsDue(db, today, filters.property);
  const closed = requests && !rentals(db, today).length;
  // The report's own default is this month, so only pass dates that are set here.
  const { property, room, from, to } = filters;
  const report = { tab: "Income", property, room, ...((from || to) && { from: from || "", to: to || "" }) };
  function exportExpenses() {
    download([["Property", "Room", "Title", "Category", "Supplier", "Payment date", "Due date", "Payment status", "Currency", "Amount", "Cash movement", "Tenant share", "Tenant pays supplier directly", "Voided reason"].map(k => tr(k)),
      ...expenses.map(e => [names[e.property], names[e.room], e.title, tr(e.category), e.supplier, e.paid, payment(e, charges).due, tr(expenseStatus(e, today, charges)), e.currency,
        decimal(e.amount, e.currency), decimal(landlordCost(e) ? -e.amount : 0, e.currency), decimal(e.share, e.currency),
        tr(e.direct ? "Yes" : "No"), e.voided])], "expenses.csv");
  }
  if (!db.properties.length) return <article className={s.card}><button onClick={() => open("Property", {})}>{tr("Add property")}</button></article>;
  return <>
    {requests && !filters.id && <Metrics rows={scope} status={filters.status} today={today} choose={status => setFilters({ ...filters, status })}/>}
    <Filters {...{ db, names, filters, setFilters, requests, today }} />
    {closed && <p className="empty">{tr("Requests are only for tenants who are renting now. Record other repairs under Expenses.")}</p>}
    {requests ? rows.length ? rows.map(r => <Request key={r.id} r={r} tip={isOpen(r) && tip?.id === r.id && tip.button} {...{ setStatus, setTip }} {...props}/>) :
      !closed && <p className="empty">{tr("No requests to show.")}</p> : <>
      {!filters.id && !!repeating.length && <Repeating rows={repeating} {...props} change={change} />}
      <article className={s.card}>
        <div className={s.line}><h2>{tr("Expenses")} ({expenses.length - voided})
          {!!voided && <span className={s.aside}>{tr("{{count}} voided", { count: voided })}</span>}</h2>
          {!filters.id && db.expenses.length > 1 && <select className={s.sort} aria-label={tr("Sort by")} value={filters.sort || ""}
            onChange={e => setFilters({ ...filters, sort: e.target.value })}>
            <option value="">{tr("Newest first")}</option>
            <option value="Highest amount">{tr("Amount (High to low)")}</option>
            <option value="Due date">{tr("Due date (Earliest first)")}</option>
          </select>}
          <div className={s.actions}>
            {!!db.agreements.length && <button onClick={() => go("Dashboard", report)}>{tr("View income & expenses")} <ArrowUpRight size={15}/></button>}
            <button disabled={!expenses.length} onClick={exportExpenses}>{tr("Export CSV")}</button>
          </div></div>
        {!!expenses.length && <div className={s.figures}>
          <div>{tr("Paid by landlord")}<strong>{groupedMoney(paid)}</strong></div>
          {!!owed.length && <div>{tr("Tenants owe")}<strong>{groupedMoney(owed)}</strong></div>}
          {!!unpaid.length && <div>{tr("Unpaid invoices")}<strong>{groupedMoney(unpaid)}</strong></div>}
          {!!direct.length && <div>{tr("Tenants pay directly")}<strong>{groupedMoney(direct)}</strong></div>}
        </div>}
        {expenses.map(e => <Expense key={e.id} e={e} {...props}/>)}
      </article>
    </>}
  </>;
}
