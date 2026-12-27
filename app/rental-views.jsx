import { calendarDate, tr } from "./i18n.mjs";
import { scale, groupedMoney } from "./currency.mjs";
import { add, money, sum } from "./ledger.mjs";
import { Actions } from "./properties";
import { agreementStatus, billDefaults, billStatus, depositState, paymentWindow, switchPaymentTab } from "./rental-workflows.mjs";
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

export function Agreements({ selected, accounts, today, names, index, date, open, jump, describeBills, blank, createdId, nextActions }) {
  if (!selected.length) return blank("No agreements match these filters.");
  return selected.map(a => {
    const status = agreementStatus(a, today);
    const term = a.terms.findLast(t => t.start <= today) || a.terms[0];
    const unpaid = accounts.charges.filter(c => c.agreement === a.id && c.left);
    const next = unpaid.find(c => c.type === "Rent" && c.due >= today);
    const balance = sum(unpaid.filter(c => c.due <= today), "left");
    const last = a.terms.at(-1);
    const renew = () => open("Agreement", {}, {
      renewal: true, tenant: a.tenant, property: index[a.room].property, room: a.room,
      start: add(a.end, 1), amount: last.amount / scale(a.currency), frequency: last.frequency,
      timing: a.advance ? "In advance" : "In arrears", deposit: a.deposit / scale(a.currency),
      depositType: a.depositType, ...a.arrangements,
    });
    return <article className={styles.card} key={a.id}>
      <header>
        <h2>{names[a.id]}</h2>
        <Status value={status} />
        <Actions name={names[a.id]}>
          {status !== "Ended" && <button onClick={() => open("Change rent", a)}>{tr("Change rent")}</button>}
          <button onClick={() => open("End agreement", a)}>{a.end ? tr("Edit end date") : tr("End agreement")}</button>
          {a.end && <button onClick={renew}>{tr("Renew agreement")}</button>}
        </Actions>
      </header>
      {a.id === createdId && nextActions}
      <div className={styles.facts}>
        <span>{status === "Ended" ? tr("Final rent") : status === "Upcoming" ? tr("Starting rent") : tr("Current rent")}
          <strong>{money(term.amount, a.currency)} · {tr(term.frequency)}</strong></span>
        <span>{tr("Next rent due")}<strong>{next ? date(next.due) : tr("None scheduled")}</strong></span>
        <span>{tr("Outstanding through today")}<strong>{money(balance, a.currency)}</strong></span>
      </div>
      <div className={styles.links}>
        <span>{date(a.start)} – {a.end ? date(a.end) : tr("Ongoing")}</span>
        {jump("Payments", { agreement: a.id }, "Schedule")}
        {jump("Deposits", { agreement: a.id }, "Deposit")}
      </div>
      <details className={styles.details}>
        <summary>{tr("Rent terms and bill arrangements")}</summary>
        <p>{a.advance ? tr("In advance") : tr("In arrears")} · {describeBills(a.arrangements)}</p>
        {a.terms.map(t => <p key={t.start}>{tr("From")} {date(t.start)} · {money(t.amount, a.currency)} {tr(t.frequency)} {tr("· First due")} {date(t.due)}</p>)}
      </details>
    </article>;
  });
}

export function Bills({ db, accounts, filtered, matchingBills, today, names, date, filters, open, history, chargeList, blank }) {
  const rows = matchingBills.map(b => {
    const shares = filtered.filter(c => c.billId === b.id);
    const status = b.cancelled ? "Cancelled" : billStatus(shares, today);
    const entries = accounts.entries.filter(e => e.target === b.id + ":" + e.agreement);
    return { b, shares, status, entries };
  }).filter(r => filters.billStatus ? r.status === filters.billStatus : !r.b.cancelled)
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
    return <article key={b.id} className={styles.card}>
      <header><h2>{title}</h2><Status value={status} />
        <Actions name={title}>
          <button onClick={() => open("Bill", {}, { ...billDefaults(b, true), duplicate: true })}>{tr("Duplicate bill")}</button>
          {!b.cancelled && <>
            <button disabled={locked} onClick={() => open("Bill", b)}>{tr("Edit bill")}</button>
            <button disabled={locked} onClick={() => open("Cancel bill", b)}>{tr("Cancel bill")}</button>
          </>}
        </Actions>
      </header>
      <div className={styles.links}>
        <span>{date(b.start)} – {date(b.end)} · {tr("Due")} {date(b.due)}</span>
        {(scoped || b.cancelled) && <strong>{tr("Full bill")} {money(b.amount, b.currency)}</strong>}
      </div>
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
  const activity = new Set(accounts.entries.filter(e => !["Rent", "Bill"].includes(e.kind)).map(e => e.agreement));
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
              {pending && <button onClick={() => open("Settle deposit", a)}>{tr("Settle deposit")}</button>}
              {status === "Settled" ? <button onClick={() => update({ ...filters, agreement: a.id, view: "history", from: "", to: "" })}>{tr("View history")}</button>
                : <button onClick={record}>{missing ? held ? tr("Receive remaining") : tr("Receive deposit") : tr("Manage deposit")}</button>}
            </div>}
          </div>;
        }))}
    </>}
  </>;
}

export function Payments({ filters, update, today, scopedCharges, visibleCharges, selected, accounts, historyRows, history, exportButton, panel, chargeList }) {
  const showHistory = filters.view === "history";
  const credit = selected.map(a => ({ currency: a.currency, amount: accounts.credits[a.id] }));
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
        <div>{tr("Advance credit")}<strong>{groupedMoney(credit)}</strong></div>
      </div>
      <div className={styles.tools}>
        <select aria-label={tr("Charges")} value={filters.category || (filters.window ? "Outstanding" : "")}
          onChange={e => update({ ...filters, category: e.target.value, window: e.target.value ? filters.window : "" })}>
          <option value="">{tr("All charges")}</option><option value="Outstanding">{tr("Unpaid")}</option>
          <option value="Rent">{tr("Unpaid rent")}</option><option value="Bill">{tr("Unpaid bills")}</option>
        </select>
        <select aria-label={tr("Sort charges")} value={sort} onChange={e => update({ ...filters, sort: e.target.value })}>
          {["Due date", "Latest due", "Highest amount", "Lowest amount"].map(s => <option key={s} value={s}>{tr(s)}</option>)}
        </select>
      </div>
      {panel(filters.window || filters.category ? tr("{{amount}} outstanding", { amount: groupedMoney(displayed, "left", selected) }) : "All charges", chargeList(displayed))}
    </>}
  </>;
}
