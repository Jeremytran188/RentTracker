import { useState } from "react";
import { Check, ChevronDown, ChevronRight } from "lucide-react";
import { calendarDate, tr } from "./i18n.mjs";
import { scale, groupedMoney } from "./currency.mjs";
import { add, money, sum } from "./ledger.mjs";
import { dayGap } from "./dashboard-data.mjs";
import { Actions } from "./properties";
import { SetupSteps } from "./onboarding";
import { HandoverActions } from "./handover.jsx";
import { isOpen, missingProvider, providerExpense } from "./work.mjs";
import { depositKinds } from "./cash-flow.mjs";
import { moveInBalance, agreementStatus, billDefaults, billStatus, depositState, paymentWindow, switchPaymentTab } from "./rental-workflows.mjs";
import styles from "./rental-views.module.css";

function Status({ value }) {
  return <span className={styles.status} data-state={value}>{tr(value)}</span>;
}

function Tabs({ filters, update, labels, switchTab = (f, view) => ({ ...f, view }) }) {
  return <div className="switcher">
    {labels.map((label, i) => <button key={label} aria-pressed={(filters.view === "history") === !!i}
      onClick={() => update(switchTab(filters, i ? "history" : "list"))}>{tr(label)}</button>)}
  </div>;
}

function MoveInPayments({ agreement, balance, view, guide, pendingMoveIn, today, open, format, setMoveInView }) {
  const { id, currency, deposit, depositType } = agreement;
  const { deposit: depositLeft, rent, total } = balance;
  const [collapsed, setCollapsed] = useState(false);
  if (!view && !total) return null;
  const expanded = total ? !!view || !collapsed : !!view.review;

  function toggle() {
    if (!total) {
      setMoveInView({ id, review: !expanded });
      return;
    }
    setCollapsed(expanded);
    if (expanded && view) setMoveInView(null);
    if (!expanded) setMoveInView({ id });
  }

  function record(kind, defaults) {
    // Keep the result visible after the last outstanding item is recorded.
    if (!view || view.review) setMoveInView({ id });
    open(kind, defaults ? {} : agreement, defaults);
  }

  function row(label, amount, left, due, button) {
    if (!amount || (!view && !left)) return null;
    const status = !left ? "Received" : left < amount ? "Partially paid"
      : due > today ? "Upcoming" : due < today ? "Overdue" : "Pending";
    return (
      <div className="move-in-row">
        <span>{label}{due && <small>{tr("Due")} {calendarDate(due)}</small>}</span>
        <span className="move-in-amount">{format(amount)}
          {left > 0 && left < amount && <small>{tr("Remaining")} · {format(left)}</small>}
        </span>
        <span className="move-in-status" data-status={status}>
          {!left && <Check size={15} />}
          {status === "Upcoming" ? tr("Due in days", { count: dayGap(today, due) }) : tr(status)}
        </span>
        {left > 0 && button}
      </div>
    );
  }

  return (
    <div className={view ? "move-in rental-next" : "move-in move-in-pending"}>
      {pendingMoveIn && expanded && <SetupSteps step={3} />}
      {total > 0 && (view?.saved || guide) && <div className="move-in-progress">
        {view?.saved && <><Check size={16} /> {tr("Agreement saved")}</>}
        {view?.saved && guide && " · "}{guide && guide.progress}
      </div>}
      <h3>
        <button className="move-in-toggle" aria-expanded={expanded} onClick={toggle}>
          {total ? <>
            <span>{tr("Move-in payments")}</span>
            <span className="move-in-total" role="status">{tr("{{amount}} remaining", { amount: format(total) })}</span>
          </> : <span className="move-in-complete" role="status"><Check size={18} />{tr("All move-in payments recorded.")}</span>}
          {expanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
        </button>
      </h3>
      {expanded && <>
        {guide ? <p id="first-payment-hint">{guide.hint}</p>
          : total > 0 && <p>{tr("Record only payments you’ve received.")}</p>}
        <div className="move-in-items">
          {row(
            depositType === "Security" ? tr("Security deposit") : depositType || tr("Deposit"),
            deposit, depositLeft, null,
            <button onClick={() => record("Deposit", {
              agreement: id, kind: "Received", amount: depositLeft / scale(currency),
            })}>{tr("Record deposit")}</button>
          )}
          {rent && row(
            agreement.terms[0].frequency === "Monthly" ? tr("First month’s rent") : tr("First rent payment"),
            rent.amount, rent.left, rent.due,
            <button ref={guide ? guide.button : undefined}
              data-practice={guide ? "true" : undefined}
              aria-describedby={guide ? "first-payment-hint" : undefined}
              onClick={() => record("Payment", {
                agreement: id, kind: "Rent", target: rent.id, amount: rent.left / scale(currency),
              })}>{tr("Record rent")}</button>
          )}
        </div>
        {depositLeft > 0 && rent?.left > 0 &&
          <button className="primary" onClick={() => record("Record both payments")}>{tr("Record both payments")}</button>}
      </>}
    </div>
  );
}

const rentLabels = { Weekly: "Weekly rent", Fortnightly: "Fortnightly rent", Monthly: "Monthly rent", Quarterly: "Quarterly rent" };

export function Agreements({ requests, go, canShare, selected, usdOnly, accounts, today, names, index, date, open, jump, describeBills, blank, moveInView, setMoveInView, firstRentGuide, pendingMoveIn }) {
  if (!selected.length) return blank("No agreements match these filters.");
  return selected.map(a => {
    const status = agreementStatus(a, today);
    if (a.cancelled) return <article key={a.id} className={styles.card}>
      <header><h2>{names[a.id]}</h2><Status value={status} /></header>
      <div className={styles.note}>
        <p>{tr("Move-in")} · {date(a.start)}</p>
        <p>{tr("Cancelled")} · {date(a.cancelled)} · {a.cancelReason}</p>
      </div>
    </article>;
    const room = index[a.room];
    const work = requests.filter(r => r.agreement === a.id);
    const pending = work.filter(isOpen).length;
    const archived = room.archived || index[room.property].archived || index[a.tenant].archived;
    const view = moveInView?.id === a.id ? moveInView : null;
    const format = amount => money(amount, a.currency, undefined, usdOnly ? "symbol" : "code");
    const term = a.terms.findLast(t => t.start <= today) || a.terms[0];
    const unpaid = accounts.charges.filter(c => c.agreement === a.id && c.left);
    const next = unpaid.find(c => c.type === "Rent" && c.due >= today);
    const balance = sum(unpaid.filter(c => c.due <= today), "left");
    const last = a.terms.at(-1);
    const renew = () => open("Agreement", {}, {
      renewal: true, renewalId: a.id, tenant: a.tenant, property: index[a.room].property, room: a.room,
      start: add(a.end, 1), amount: last.amount / scale(a.currency), frequency: last.frequency,
      timing: a.advance ? "In advance" : "In arrears", deposit: a.deposit / scale(a.currency),
      depositType: a.depositType, ...a.arrangements,
    });
    const rentLabel = status === "Ended" ? tr("Final rent") : status === "Upcoming" ? tr("Starting rent") : tr(rentLabels[term.frequency]);
    return <article className={styles.card + " " + styles.agreement} key={a.id}>
      <header>
        <div className={styles.tenant}><h2>{names[a.tenant]}</h2><small>{names[a.room]}</small></div>
        <Status value={status} />
        <Actions name={names[a.id]}>
          <button onClick={() => open("Request", {}, { agreement: a.id })}>{tr("Add request")}</button>
          <button onClick={() => go("Requests", { agreement: a.id })}>{tr("Requests")} ({work.length})</button>
          {canShare && status !== "Ended" && <button onClick={() => open("Tenant link", a)}>{tr("Tenant link")}</button>}
          {!view && status !== "Ended" &&
            <button onClick={() => setMoveInView({ id: a.id, review: true })}>{tr("Move-in payments")}</button>}
          {status !== "Ended" && <button onClick={() => open("Change rent", a)}>{tr("Change rent")}</button>}
          {status !== "Ended" && !a.inventory?.some(item => item.check) &&
            <button onClick={() => open("Manage inventory", a)}>{tr("Manage inventory")}</button>}
          {!!a.inventory?.length && a.end &&
            <button onClick={() => open("Check returns", a)}>{tr("Check returns")}</button>}
          <button onClick={() => open("End agreement", a)}>{a.end ? tr("Edit end date") : tr("End agreement")}</button>
          {a.end && !archived && <button onClick={renew}>{tr("Renew agreement")}</button>}
          {status === "Upcoming" && <button onClick={() => open("Cancel agreement", a)}>{tr("Cancel agreement")}</button>}
        </Actions>
      </header>
      {(view || status !== "Ended") && (
        <MoveInPayments agreement={a} balance={moveInBalance(a, accounts)}
          guide={view && firstRentGuide}
          {...{ view, today, open, format, setMoveInView, pendingMoveIn }} />
      )}
      <div className={styles.facts}>
        <span>{rentLabel}
          <strong>{format(term.amount)}{(status === "Ended" || status === "Upcoming") && " · " + tr(term.frequency)}</strong></span>
        <span>{tr("Next rent due")}<strong>{next ? date(next.due) : tr("None scheduled")}</strong></span>
        <span>{tr("Unpaid rent and bills through today")}<strong>{format(balance)}</strong>
          {a.deposit > 0 && <small>{tr("Excludes deposit")}</small>}</span>
      </div>
      <div className={styles.links}>
        <span>{date(a.start)} – {a.end ? date(a.end) : tr("Ongoing")}</span>
        {status !== "Ended" && Object.values(a.arrangements).includes("Shared") &&
          <button className="link" onClick={() => open("Bill", {}, { property: index[a.room].property })}>{tr("Add bill")}</button>}
        {jump("Payments", { agreement: a.id }, "Schedule")}
        {jump("Deposits", { agreement: a.id }, "Deposit")}
        {!!pending && <button className="link" onClick={() => go("Requests", { agreement: a.id, status: "Open" })}>
          {tr("Open requests")} ({pending})</button>}
      </div>
      {!!a.inventory?.length && <details className={styles.details}>
        <summary><ChevronRight size={16} />{tr("Handover inventory")} ({a.inventory.length})</summary>
        <div className={styles.inventory}>
          <HandoverActions agreement={a} {...{ names, open }} ended={status === "Ended"} held={accounts.held[a.id]} />
        </div>
      </details>}
      <details className={styles.details}>
        <summary><ChevronRight size={16} />{tr("Rent terms and bill arrangements")}</summary>
        <p>{a.advance ? tr("Rent paid in advance") : tr("Rent paid in arrears")} · {describeBills(a.arrangements)}</p>
        {a.terms.length > 1 ? a.terms.map(t => <p key={t.start}>{tr("From")} {date(t.start)} · {format(t.amount)} {tr(t.frequency)} {tr("· First due")} {date(t.due)}</p>)
          : <p>{tr("First due date")} · {date(term.due)}</p>}
      </details>
    </article>;
  });
}

export function Bills({ db, accounts, filtered, matchingBills, today, names, date, filters, open, go, history, chargeList, blank, skipProvider }) {
  const rows = matchingBills.map(b => {
    const shares = filtered.filter(c => c.billId === b.id);
    const status = b.cancelled ? "Cancelled" : billStatus(shares, today);
    const entries = accounts.entries.filter(e => e.target === b.id + ":" + e.agreement);
    return { b, shares, status, entries };
  }).filter(r => (filters.billStatus ? r.status === filters.billStatus : !r.b.cancelled) &&
    (!filters.provider || missingProvider(db, r.b)))
    .sort((a,b) => a.b.due.localeCompare(b.b.due));
  if (!rows.length) return blank(filters.property && !db.bills.some(b => b.property === filters.property)
    ? "Select Add bill, choose a shared bill type and enter the billing dates to see participating tenants."
    : db.bills.length ? "No bills match these filters." : "Add a bill to split it among participating tenants.");
  return rows.map(({ b, shares, status, entries }) => {
    const total = sum(shares);
    const scoped = shares.length < b.shares.length;
    const remaining = sum(shares, "left");
    const paid = total - remaining;
    const locked = entries.some(e => !e.voided);
    const title = (b.label || tr(b.kind)) + " · " + names[b.property];
    const payments = entries.filter(e => shares.some(c => c.id === e.target));
    const expense = providerExpense(db, b);
    const recordProvider = () => open("Expense", {}, { prefill: { bill: b.id, property: b.property, currency: b.currency,
      title: b.label || tr(b.kind), amount: b.amount, category: b.kind === "Custom" ? "Other" : "Utilities",
      incurred: b.end < today ? b.end : today } });
    return <article key={b.id} className={styles.card}>
      <header><h2>{title}</h2><Status value={status} />
        <Actions name={title}>
          <button onClick={() => open("Bill", {}, { ...billDefaults(b, true), duplicate: true })}>{tr("Duplicate bill")}</button>
          {!b.cancelled && <>
            <button disabled={locked || !!b.expense} onClick={() => open("Bill", b)}>{tr("Edit bill")}</button>
            <button disabled={locked} onClick={() => open("Cancel bill", b)}>{tr("Cancel bill")}</button>
          </>}
        </Actions>
      </header>
      <div className={styles.links}>
        <span>{date(b.start)} – {date(b.end)} · {tr("Due")} {date(b.due)}</span>
        {(scoped || b.cancelled) && <strong>{tr("Full bill")} {money(b.amount, b.currency)}</strong>}
      </div>
      {b.expense && <p className={styles.note}>{tr("Expense reimbursement")}</p>}
      {expense && <div className={styles.links}>
        <span>{tr("Provider invoice")} {money(expense.amount, expense.currency)} · {expense.paid ? tr("Paid") + " " + date(expense.paid) : tr("Unpaid")}</span>
        <button className="link" onClick={() => go("Expenses", { id: expense.id })}>{tr("View expense")}</button>
      </div>}
      {missingProvider(db, b) && <div className={styles.links}>
        <span>{tr("Your payment to the provider isn’t recorded.")}</span>
        <button className="link" onClick={recordProvider}>{tr("Record provider expense")}</button>
        <button className="link" onClick={() => skipProvider(b)}>{tr("No provider invoice")}</button>
      </div>}
      {b.cancelled ? <p className={styles.note}>{tr("Cancelled")} {date(b.cancelled)} · {b.cancelReason}</p> : <>
        {scoped && <p className={styles.note}>{tr("Status, collections and remaining balance apply to the selected shares.")}</p>}
        <div className={styles.facts}>
          <span>{scoped ? tr("Selected shares") : tr("Full bill")} <strong>{money(total, b.currency)}</strong></span>
          <span>{tr("Collected")}<strong>{money(paid, b.currency)}</strong></span>
          <span>{tr("Remaining")}<strong>{money(remaining, b.currency)}</strong></span>
        </div>
        <progress className={styles.progress} aria-label={tr("Share collection")} max={total} value={paid} />
        <details open className={styles.details}>
          <summary>{tr("Tenant shares (")}{shares.length}){b.split && " · " + tr(b.split)}</summary>
          {chargeList(shares)}
        </details>
        <details className={styles.details}>
          <summary>{tr("Bill payments (")}{payments.length})</summary>
          {history(payments)}
        </details>
        {locked && <p className={styles.note}>{tr("Void linked payments or deposit applications before editing or cancelling this bill.")}</p>}
      </>}
    </article>;
  });
}

export function Deposits({ selected, accounts, today, person, open, history, dep, blank, panel, filters, update }) {
  const activity = new Set(accounts.entries.filter(e => depositKinds.includes(e.kind)).map(e => e.agreement));
  const rows = selected.map(a => {
    const held = accounts.held[a.id];
    return { a, currency: a.currency, held, ...depositState(a, held, today, activity.has(a.id)) };
  }).sort((a,b) => Number(b.status === "Return pending") - Number(a.status === "Return pending"));
  return <>
    <Tabs {...{ filters, update }} labels={["Balances", "Transaction history"]} />
    {filters.view === "history" ? panel("Deposit history", history(dep)) : <>
      <div className="summary">
        <span>{tr("Currently held")}<strong>{groupedMoney(rows, "held")}</strong></span>
        <span>{tr("Still required")}<strong>{groupedMoney(rows, "missing")}</strong></span>
        <span>{tr("Return pending")}<strong>{groupedMoney(rows.filter(r => r.status === "Return pending"), "held", rows)}</strong></span>
      </div>
      {panel("Deposit balances", !rows.length ? blank("No agreements match these filters.") :
        rows.map(({ a, held, status, missing }) => {
          const pending = status === "Return pending";
          const exempt = status === "No deposit required";
          const record = () => open("Deposit", {}, {
            agreement: a.id, kind: missing ? "Received" : "Returned",
            amount: missing ? missing / scale(a.currency) : "",
          });
          return <div key={a.id} className={styles.deposit}>
            {person(a.id)}
            <div>
              <Status value={status} />
              {!exempt && <small>{a.depositType === "Security" ? tr("Security") : a.depositType} {tr("· Required")} {money(a.deposit, a.currency)}</small>}
              <small>{calendarDate(a.start)} – {calendarDate(a.end) || tr("Ongoing")}</small>
            </div>
            {!exempt && <div><strong>{tr("Held")} {money(held, a.currency)}</strong>{!!missing && <small>{tr("Remaining")} {money(missing, a.currency)}</small>}</div>}
            {!exempt && <div className={styles.buttons}>
              {pending && !!a.inventory?.length &&
                <button onClick={() => open("Check returns", a)}>{tr("Check returns")}</button>}
              {pending && <button onClick={() => open("Settle deposit", a)}>{tr("Settle deposit")}</button>}
              {status === "Settled" ? <button onClick={() => update({ ...filters, agreement: a.id, view: "history", from: "", to: "" })}>{tr("View history")}</button>
                : <button onClick={record}>{missing ? held ? tr("Receive remaining") : tr("Receive deposit") : tr("Manage deposit")}</button>}
            </div>}
          </div>;
        }))}
    </>}
  </>;
}

export function Payments({ open, filters, update, today, scopedCharges, visibleCharges, selected, accounts, historyRows, history, exportButton, panel, chargeList }) {
  const showHistory = filters.view === "history";
  const credit = selected.map(a => ({ currency: a.currency, amount: accounts.credits[a.id] }));
  const creditor = selected.find(a => accounts.credits[a.id] > 0);
  const windows = ["Overdue", "Due today", "Next 7 days"];
  // Quick dates replace the active period, so their totals must do the same.
  const types = scopedCharges.filter(c => !filters.category || filters.category === "Outstanding" || c.type === filters.category);
  const sort = filters.sort || "Due date";
  const displayed = [...visibleCharges];
  if (sort === "Highest amount") displayed.sort((a,b) => a.currency.localeCompare(b.currency) || (b.left || b.amount) - (a.left || a.amount));
  if (sort === "Lowest amount") displayed.sort((a,b) => a.currency.localeCompare(b.currency) || (a.left || a.amount) - (b.left || b.amount));
  if (sort === "Latest due") displayed.reverse();
  return <>
    <Tabs {...{ filters, update }} switchTab={switchPaymentTab} labels={["Charges", "Payment history"]} />
    {showHistory ? panel(tr("transaction", { count: historyRows.length }),
      history(historyRows), exportButton(historyRows)) : <>
      <div className={styles.windows}>
        {windows.map(label => <button key={label} aria-pressed={filters.window === label}
          onClick={() => update({ ...filters, from: "", to: "", custom: false, window: filters.window === label ? "" : label })}>
          {tr(label)}<strong>{groupedMoney(types.filter(c => paymentWindow(c, today) === label), "left", selected)}</strong>
        </button>)}
        <div>{tr("Advance credit")}<strong>{groupedMoney(credit)}</strong>
          {credit.some(c => c.amount > 0) && <button className="link" onClick={() => open("Refund credit", {},
            { agreement: credit.filter(c => c.amount > 0).length === 1 ? creditor.id : "" })}>{tr("Refund credit")}</button>}</div>
      </div>
      <div className={styles.tools}>
        <label>{tr("Filter by")}
          <select value={filters.category || (filters.window ? "Outstanding" : "")}
            onChange={e => update({ ...filters, category: e.target.value, window: e.target.value ? filters.window : "" })}>
            <option value="">{tr("All charges")}</option><option value="Outstanding">{tr("Unpaid")}</option>
            <option value="Rent">{tr("Unpaid rent")}</option><option value="Bill">{tr("Unpaid bills")}</option>
          </select>
        </label>
        <label>{tr("Sort by")}
          <select value={sort} onChange={e => update({ ...filters, sort: e.target.value })}>
            <option value="Due date">{tr("Due date (Earliest first)")}</option>
            <option value="Latest due">{tr("Due date (Latest first)")}</option>
            <option value="Highest amount">{tr("Amount (High to low)")}</option>
            <option value="Lowest amount">{tr("Amount (Low to high)")}</option>
          </select>
        </label>
      </div>
      {panel(filters.window || filters.category ? tr("{{amount}} outstanding", { amount: groupedMoney(displayed, "left", selected) }) : "All charges", chargeList(displayed))}
    </>}
  </>;
}
