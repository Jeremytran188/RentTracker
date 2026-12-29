import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { decimal, money } from "./currency.mjs";
import { CurrencyInput } from "./currency-input";
import { Photos } from "./handover.jsx";
import { tr, calendarDate } from "./i18n.mjs";
import { activeBill, categories, expenseCategories, inventoryPurchase, reimbursement, repeats, statuses, voidExpense, workRecord } from "./work.mjs";
import styles from "./work.module.css";

function initial({ item: saved = {}, defaults = {}, kind }, db, today) {
  // A provider bill or repeating expense fills in a new record that hasn't been saved yet.
  const item = defaults.prefill || saved;
  const source = db.requests.find(r => r.id === (defaults.request || item.request));
  const lease = db.agreements.find(a => a.id === (item.agreement || defaults.agreement || source?.agreement));
  const room = db.rooms.find(r => r.id === (item.room || defaults.room || lease?.room || source?.room));
  const properties = db.properties.filter(p => !p.archived);
  const property = defaults.property || room?.property || source?.property || (properties.length === 1 ? properties[0].id : "");
  return {
    status: "New", category: source?.category || (kind === "Expense" ? "Maintenance" : "Repair"), priority: "Normal",
    stage: lease ? "During tenancy" : room ? "Viewing" : "Property maintenance", responsibility: source?.responsibility || "Landlord",
    property, room: room?.id || "", agreement: lease?.id || "", tenant: lease?.tenant || source?.tenant || defaults.tenant || "",
    title: source?.title || "", request: source?.id, incurred: today, ...item,
    estimate: item.estimate == null ? "" : decimal(item.estimate, item.currency),
    amount: item.amount ? decimal(item.amount, item.currency) : "",
    share: item.share ? decimal(item.share, item.currency) : "",
    paid: item.id ? !!item.paid : item.paid ?? true, date: (item.id ? item.paid : item.date) || today, reason: "",
    due: kind === "Reimbursement" ? today : item.due || "",
  };
}

export default function WorkForm({ action, db, actor, today, names, save, close, owner }) {
  const { kind, item = {} } = action;
  const request = kind === "Request";
  const expense = kind === "Expense";
  const sharing = kind === "Tenant link";
  const [v, set] = useState(() => initial(action, db, today));
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [processing, setProcessing] = useState(false);
  const dialog = useRef(null);
  useEffect(() => { dialog.current.showModal(); }, []);
  const update = delta => set(prev => ({ ...prev, ...delta }));
  const currency = db.properties.find(p => p.id === v.property)?.currency || "USD";
  const linked = request && item.id && db.expenses.some(e => e.request === item.id);
  const fixed = expense && (v.request || v.bill || activeBill(db, item)) || item.source || item.inventoryItem;
  const showRental = request || v.tenant || v.agreement || v.responsibility !== "Landlord";
  const rooms = db.rooms.filter(r => !v.property || r.property === v.property);
  const leases = db.agreements.filter(a => a.id === v.agreement || (!a.cancelled &&
    (!v.property || rooms.some(r => r.id === a.room)) &&
    (!v.room || v.room === a.room) && (!v.tenant || v.tenant === a.tenant)));
  function change(key, value) {
    const next = { [key]: value };
    if (key === "agreement" && value) {
      const a = db.agreements.find(a => a.id === value);
      next.room = a.room;
      next.tenant = a.tenant;
      next.property = db.rooms.find(r => r.id === a.room).property;
      next.conditional = false;
      if (!item.id) next.stage = "During tenancy";
    }
    if (key === "property") next.room = "";
    if (key === "room" && value) {
      next.property = rooms.find(r => r.id === value).property;
      if (request && !item.id && v.stage === "Property maintenance") next.stage = "Viewing";
    }
    if (["property", "room", "tenant"].includes(key)) next.agreement = "";
    if (next.property && next.property !== v.property) Object.assign(next, { estimate: "", amount: "", share: "" });
    update(next);
  }
  function select(key, label, options, optional = false, disabled = false) {
    return <label>{tr(label)}<select name={key} value={v[key] || ""} required={!optional}
      disabled={!!disabled} onChange={e => change(key, e.target.value)}>
      {(optional || !v[key]) && <option value="">—</option>}
      {options.map(o => typeof o === "string" ? <option key={o} value={o}>{tr(o)}</option> :
        <option key={o.id} value={o.id}>{names[o.id]}{o.start && " · " + calendarDate(o.start)}</option>)}
    </select></label>;
  }
  function input(key, label, type = "text", required = false) {
    return <label>{tr(label)}<input type={type} name={key} value={v[key] || ""} required={required}
      maxLength={key === "title" ? 120 : 200} max={key === "date" ? today : undefined}
      onChange={e => change(key, e.target.value)} /></label>;
  }
  function amount(key, label) {
    return <label>{tr(label)} · {currency}<CurrencyInput name={key} currency={currency} required={expense}
      value={v[key]} onChange={e => change(key, e.target.value)} /></label>;
  }
  function check(key, label) {
    return <label className="check"><input type="checkbox" name={key} checked={!!v[key]}
      onChange={e => change(key, e.target.checked)} />{tr(label)}</label>;
  }
  async function submit(e) {
    e.preventDefault();
    if (busy || processing) return;
    setError("");
    setBusy(true);
    try {
      if (sharing) {
        const revoke = e.nativeEvent.submitter.value === "revoke";
        const token = crypto.randomUUID();
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
        const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
        const portal = revoke ? null : { hash, expires: Date.now() + 90 * 86400000 };
        await save({ ...db, agreements: db.agreements.map(a => a.id === item.id ? { ...a, portal } : a) });
        if (!revoke) {
          setUrl(location.origin + "/requests#" + owner + "/" + token);
          return;
        }
      } else {
        const data = kind === "Reimbursement" ? reimbursement(db, item, v.agreement, v.due, actor)
          : kind === "Void expense" ? voidExpense(db, item.id, v.reason, actor, today)
          : kind === "Add to inventory" ? inventoryPurchase(db, item, v.title, today, actor)
          : workRecord(db, kind, item, v, actor, today);
        await save(data);
      }
      close();
    } catch (err) {
      setError(err.name === "QuotaExceededError" ? "Storage full. Remove photos and try again." : err.message);
    } finally { setBusy(false); }
  }
  const title = request || expense ? (item.id ? "Edit " : "Add ") + kind.toLowerCase() : kind;
  return <dialog ref={dialog} aria-labelledby="work-heading" className={styles.dialog}
    onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
    <header><h2 id="work-heading">{tr(title)}</h2><button disabled={busy} aria-label={tr("Close")} onClick={close}><X /></button></header>
    <form onSubmit={submit}>
      {sharing ? <>
        <strong>{names[item.id]}</strong>
        <p>{tr("Anyone with this link can submit and track requests. Share privately. It expires in 90 days or when the rental ends.")}</p>
        {url ? <label>{tr("Copy this link before closing")}<input value={url} readOnly onFocus={e => e.target.select()} /></label>
          : item.portal && <p>{tr("Replacing the link disables the old one.")}</p>}
      </> : kind === "Reimbursement" ? <>
        <p>{item.title} · <strong>{money(item.share, item.currency)}</strong></p>
        {select("agreement", "Agreement", leases, false, item.agreement)}
        {input("due", "Due date", "date", true)}
        <p>{tr("Confirm to charge this tenant a separate bill.")}</p>
      </> : kind === "Void expense" ? <>
        <p>{item.title} · <strong>{money(item.amount, item.currency)}</strong></p>
        <p>{tr("Voiding removes this expense from all totals. The record stays in the list.")}</p>
        {input("reason", "Correction reason", "text", true)}
      </> : kind === "Add to inventory" ? <>
        <p>{tr(item.agreement ? "Handover inventory" : "Room inventory template")} · {names[item.agreement || item.room]}</p>
        {input("title", "Item name", "text", true)}
      </> : <>
        {input("title", "Title", "text", true)}
        {v.bill && <p className="hint">{tr("This is the provider’s invoice for a bill you split between tenants.")}</p>}
        <div className={styles.grid}>
          {select("property", "Property", db.properties, false, fixed || linked)}
          {select("room", "Room", rooms, true, fixed || linked)}
          {showRental && select("tenant", "Tenant", db.tenants, true, fixed)}
          {showRental && select("agreement", "Agreement", leases, true, fixed)}
        </div>
        {request && !v.tenant && v.stage === "Viewing" && input("contact", "Prospective tenant")}
        <div className={styles.grid}>
          {select("category", "Category", request ? categories : expenseCategories)}
          {request && select("stage", "Stage", ["Viewing", "During tenancy", "Property maintenance"])}
          {request && select("status", "Status", statuses)}
          {request && select("priority", "Priority", ["Low", "Normal", "High", "Urgent"])}
          {request && input("due", "Due date", "date")}
          {request && input("assignee", "Assigned to")}
          {expense && input("supplier", "Supplier")}
        </div>
        {request && !v.agreement && v.stage === "Viewing" && check("conditional", "Conditional on renting")}
        <label>{tr("Description")}<textarea name="description" maxLength={2000} value={v.description || ""}
          onChange={e => update({ description: e.target.value })} /></label>
        <div className={styles.grid}>
          {request ? amount("estimate", "Estimated cost") : amount("amount", "Amount")}
          {select("responsibility", "Responsible party", ["Landlord", "Tenant", "Shared"], false, v.bill)}
          {expense && v.responsibility === "Shared" && amount("share", "Tenant share")}
          {expense && input("incurred", "Expense date", "date", true)}
        </div>
        {expense && <>
          {v.responsibility === "Tenant" && check("direct", "Tenant pays supplier directly")}
          {check("paid", "Paid")}
          <div className={styles.grid}>
            {v.paid ? input("date", "Payment date", "date", true) : input("due", "Invoice due date (optional)", "date")}
            {!v.request && !v.bill && select("repeat", "Repeats (optional)", repeats, true)}
          </div>
          {v.repeat && <p className="hint">{tr("You’ll be reminded to record the next one. Nothing is added automatically.")}</p>}
          {v.responsibility !== "Landlord" && <p className="hint">{tr("Saving an expense does not bill the tenant.")}</p>}
        </>}
        {request && input("note", "Add note")}
        <h3>{tr(expense ? "Receipts" : "Photos")}</h3>
        <Photos item={{ ...v, name: v.title }} {...{ update, processing, setProcessing }} />
      </>}
      {error && <p role="alert">{tr(error)}</p>}
      <footer>
        {sharing && item.portal && !url && <button disabled={busy} value="revoke">{tr("Revoke link")}</button>}
        <button type="button" disabled={busy} onClick={close}>{tr(url ? "Done" : "Cancel")}</button>
        {!url && <button className="primary" disabled={busy || processing || (kind === "Reimbursement" && !leases.length)}>{tr(sharing
          ? item.portal ? "Replace link" : "Create link" : kind === "Reimbursement" ? "Confirm" : kind === "Void expense" ? kind : "Save")}</button>}
      </footer>
    </form>
  </dialog>;
}
