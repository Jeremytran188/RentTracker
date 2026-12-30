import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { X } from "lucide-react";
import { decimal, money } from "./currency.mjs";
import { CurrencyInput } from "./currency-input";
import { Photos } from "./handover.jsx";
import { SetupSteps } from "./onboarding";
import { tr, calendarDate } from "./i18n.mjs";
import { activeBill, billsTenant, categories, costDate, costPayers, divideCost, expenseCategories, hasAddedRequest, inventoryPurchase, linkableRequests, reimbursement, rentals, requestDate, requestLease, repeats, statusLabel, voidExpense, workRecord } from "./work.mjs";
import styles from "./work.module.css";

// The first request someone adds is split into these steps, each with a tip.
const guideSteps = ["Request", "Details", "Notes and photos"];
const guideTips = [
  "Say what needs doing, such as Fix the kitchen tap, and choose the tenant. Only tenants who are renting now are listed.",
  "Check the day it happened. Set a due date to see when the work is due soon or overdue. You can change these later.",
  "Notes and photos are optional. After you select Save, you’ll see where to add costs and mark the work as done.",
];

// The request's own tenant first, then everyone else by name.
const payerOrder = (own, names) => (a, b) => (b === own) - (a === own) || names[a].localeCompare(names[b]);

// Reopens a cost with the shares it was saved with. They count as equal only if dividing it again gives the same amounts.
function division(item, bill, names) {
  const shares = bill?.shares || (item.share ? [{ agreement: item.agreement, amount: item.share }] : []);
  const payers = shares.map(s => s.agreement).sort(payerOrder(item.agreement, names));
  const landlord = item.responsibility === "Shared";
  const even = bill?.split === "Equal" && divideCost(decimal(item.amount, item.currency), item.currency, payers, landlord)
    .every(row => row.agreement === "landlord" || row.amount === shares.find(s => s.agreement === row.agreement).amount);
  return { ...(bill && { payers }), ...(shares.length + landlord > 1 && !even ? { split: "Manual",
    parts: Object.fromEntries(shares.map(s => [s.agreement, decimal(s.amount, item.currency)])) } : { split: "Equal" }) };
}

function initial({ item: saved = {}, defaults = {}, kind }, db, today, names) {
  // A provider bill or repeating expense fills in a new record that hasn't been saved yet.
  const item = defaults.prefill || saved;
  const source = db.requests.find(r => r.id === (defaults.request || item.request));
  // Preselect the tenant for a new request when only one fits where it was started.
  const current = kind === "Request" && !item.id && rentals(db, today, defaults);
  const lease = current ? current.length === 1 && current[0]
    : db.agreements.find(a => a.id === (item.agreement || defaults.agreement)) || requestLease(db, source);
  const room = db.rooms.find(r => r.id === (item.room || defaults.room || lease?.room || source?.room));
  const properties = db.properties.filter(p => !p.archived);
  const bill = kind === "Expense" && activeBill(db, item) || undefined;
  const property = defaults.property || room?.property || source?.property || (properties.length === 1 ? properties[0].id : "");
  const responsibility = defaults.split ? "Tenant" : item.responsibility || "Landlord";
  return {
    category: source?.category || (kind === "Expense" ? "Maintenance" : "Repair"), priority: "Normal",
    property, room: room?.id || "", agreement: lease?.id || "", tenant: lease?.tenant || source?.tenant || defaults.tenant || "",
    title: source?.title || "", request: source?.id, ...item,
    amount: item.amount ? decimal(item.amount, item.currency) : "",
    paid: item.id ? !!item.paid : !!item.bill, reason: "",
    date: (!item.id ? item.date : kind === "Request" ? requestDate(item) : item.paid) || today,
    due: kind === "Reimbursement" ? today : item.due || "", billDue: bill?.due || today,
    landlord: responsibility !== "Tenant",
    payers: responsibility === "Landlord" ? [] : [item.agreement ?? (lease?.id || "")],
    ...division(item, bill, names),
  };
}

export default function WorkForm({ action, db, actor, today, names, save, close, viewBill }) {
  const { kind, item = {} } = action;
  const request = kind === "Request";
  const expense = kind === "Expense";
  const sharing = kind === "Tenant link";
  // A billed cost can't be voided, so say that instead of asking for a reason first.
  const blocking = kind === "Void expense" && activeBill(db, item);
  // Saving updates the tenant's bill, or cancels it if they no longer owe anything.
  const bill = expense && activeBill(db, item);
  const [v, set] = useState(() => initial(action, db, today, names));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [processing, setProcessing] = useState(false);
  // The step of the guide, or null for the whole form.
  const [step, setStep] = useState(() => request && !item.id && !hasAddedRequest(db, actor) ? 0 : null);
  const guiding = step != null;
  // What to fill in or select next, which is highlighted. Everything after the title and tenant can stay as it is.
  const prompt = guiding && (step ? "next" : !v.title.trim() ? "title" : !v.agreement ? "agreement" : "next");
  const lastStep = !guiding || step === guideSteps.length - 1;
  const shows = n => !guiding || step === n;
  const dialog = useRef(null);
  const tip = useRef(null);
  useEffect(() => { dialog.current.showModal(); }, []);
  const update = delta => set(prev => ({ ...prev, ...delta }));
  const currency = db.properties.find(p => p.id === v.property)?.currency || "USD";
  const linked = request && item.id && db.expenses.some(e => e.request === item.id);
  const fixed = expense && (v.request || v.bill) || item.source || item.inventoryItem;
  // A provider invoice is recorded for a bill. A split cost has a bill too, but it was paid like any other cost.
  const invoice = v.bill && !item.share;
  // Whoever is ticked on this list pays. The landlord always pays provider invoices, so those have no list.
  const choosing = expense && !invoice;
  const people = choosing && v.request ? costPayers(db, { ...v, incurred: costDate(db, item, v), paid: v.date }, bill).map(a => a.id) : [];
  // Without a request it's only the expense's own tenant, who has no name until an agreement is chosen. A share that was
  // saved like that keeps its place on the list.
  const kept = item.share && !bill && (item.agreement || "") === v.agreement;
  if (choosing && !people.includes(v.agreement) && (!people.length || kept)) people.push(v.agreement);
  people.sort(payerOrder(v.agreement, names));
  const payers = people.filter(id => v.payers.includes(id));
  const several = payers.length > 1;
  const landlord = !choosing || v.landlord;
  const responsibility = !payers.length ? "Landlord" : landlord ? "Shared" : "Tenant";
  // Only the expense's own tenant can pay the supplier without a bill.
  const alone = !landlord && !several && payers[0] === v.agreement;
  const direct = alone && !!v.direct;
  const dividing = payers.length + (landlord ? 1 : 0) > 1;
  const manual = dividing && v.split === "Manual";
  const parts = manual ? v.parts || {} : undefined;
  let shares = new Map(), problem;
  if (choosing) try {
    shares = new Map(divideCost(v.amount, currency, payers, landlord, parts).map(s => [s.agreement, s.amount]));
  } catch (err) { problem = err; }
  const tenantTotal = [...shares].reduce((total, [id, amount]) => id === "landlord" ? total : total + amount, 0);
  const values = !expense ? v : { ...v, cancelReason: tr("Expense updated"), responsibility, direct, parts,
    payers: payers.length ? payers : undefined, share: decimal(tenantTotal, currency) };
  const billing = expense && billsTenant(db, item, values);
  // The list already names the tenants of a request.
  const showRental = choosing && !v.request && (v.tenant || v.agreement || payers.length);
  const rooms = db.rooms.filter(r => !v.property || r.property === v.property);
  const leases = db.agreements.filter(a => a.id === v.agreement || (!a.cancelled &&
    (!v.property || rooms.some(r => r.id === a.room)) &&
    (!v.room || v.room === a.room) && (!v.tenant || v.tenant === a.tenant)));
  // Best matches first. An existing request keeps its own agreement, and its expenses keep it in the same room.
  const near = request ? rentals(db, today, action.defaults) : [];
  const tenants = !request ? [] : db.agreements.filter(a => a.id === item.agreement ||
    (rentals(db, today).includes(a) && (!linked || a.room === item.room)))
    .sort((a, b) => near.includes(b) - near.includes(a) || names[a.id].localeCompare(names[b.id]));
  // A repeating expense never belongs to one request, and a provider invoice belongs to its bill.
  const requests = expense && !v.bill && !v.repeat ? linkableRequests(db, v).map(r => ({ id: r.id,
    title: [r.title, !v.room && names[r.room], tr(statusLabel(r))].filter(Boolean).join(" · ") })) : [];
  // Moves the focus too, so keyboards and screen readers continue from the fields that just appeared.
  function goTo(next) {
    flushSync(() => { setError(""); setStep(next); });
    (tip.current || dialog.current.querySelector("[name=title]")).focus();
  }
  function change(key, value) {
    const next = { [key]: value };
    if (key === "request" && value) {
      const source = db.requests.find(r => r.id === value);
      next.room = source.room || "";
      if (!v.agreement) {
        next.tenant = v.tenant || source.tenant || "";
        next.agreement = requestLease(db, source)?.id || "";
      }
    }
    if (key === "agreement" && value) {
      const a = db.agreements.find(a => a.id === value);
      next.room = a.room;
      next.tenant = a.tenant;
      next.property = db.rooms.find(r => r.id === a.room).property;
    }
    if (request && key === "agreement" && !value)
      Object.assign(next, { property: item.property, room: item.room, tenant: item.tenant });
    if (key === "property") next.room = "";
    if (key === "room" && value) next.property = rooms.find(r => r.id === value).property;
    if (["property", "room", "tenant"].includes(key)) next.agreement = "";
    if (["property", "room", "tenant", "agreement", "request"].includes(key)) {
      // The list may change, so the expense's own tenant takes over from whoever was ticked, with the share typed for them.
      const agreement = next.agreement ?? v.agreement;
      next.payers = payers.length ? [agreement] : [];
      next.parts = { [agreement]: v.parts?.[v.agreement] };
    }
    if (next.property && next.property !== v.property) Object.assign(next, { amount: "", parts: undefined });
    update(next);
  }
  function select(key, label, options, optional = false, disabled = false) {
    return <label data-prompt={prompt === key || undefined}>{tr(label)}<select name={key} value={v[key] || ""} required={!optional}
      disabled={!!disabled} onChange={e => change(key, e.target.value)}>
      {(optional || !v[key]) && <option value="">—</option>}
      {options.map(o => typeof o === "string" ? <option key={o} value={o}>{tr(o)}</option> :
        <option key={o.id} value={o.id}>{o.title || names[o.id]}{o.start && " · " + calendarDate(o.start)}</option>)}
    </select></label>;
  }
  function input(key, label, type = "text", required = false) {
    return <label data-prompt={prompt === key || undefined}>{tr(label)}<input type={type} name={key} value={v[key] || ""} required={required}
      maxLength={key === "title" ? 120 : 200} max={key === "date" ? today : undefined}
      onChange={e => change(key, e.target.value)} /></label>;
  }
  function amount(key, label) {
    return <label>{tr(label)} · {currency}<CurrencyInput name={key} currency={currency} required
      value={v[key]} onChange={e => change(key, e.target.value)} /></label>;
  }
  function check(key, label) {
    return <label className="check"><input type="checkbox" name={key} checked={!!v[key]}
      onChange={e => change(key, e.target.checked)} />{tr(label)}</label>;
  }
  // Someone without a name can't share a bill with others.
  const tick = (id, on) => update({ payers: !on ? payers.filter(p => p !== id) : id ? [...payers.filter(Boolean), id] : [id] });
  // Shows what everyone will pay before saving, because this form has no review step.
  function costSplit() {
    return <fieldset className={styles.payers}>
      <legend>{tr("Split between")}</legend>
      {dividing && select("split", "Allocation", ["Equal", "Manual"])}
      <div>
        <label className="check"><input type="checkbox" name="landlord" checked={landlord}
          onChange={e => update({ landlord: e.target.checked })} />{tr("Landlord")}</label>
        {shares.has("landlord") && <strong>{money(shares.get("landlord"), currency)}</strong>}
      </div>
      {people.map(id => <div key={id}>
        <label className="check"><input type="checkbox" name={"payer" + id} checked={payers.includes(id)}
          onChange={e => tick(id, e.target.checked)} />{names[id] || names[v.tenant] || tr("Tenant")}</label>
        {!manual && shares.has(id) && <strong>{money(shares.get(id), currency)}</strong>}
        {manual && payers.includes(id) && <label>{tr("Share ({{currency}})", { currency })}<CurrencyInput name={"part" + id} currency={currency} required
          value={v.parts?.[id] || ""} onChange={e => update({ parts: { ...v.parts, [id]: e.target.value } })} /></label>}
      </div>)}
    </fieldset>;
  }
  async function submit(e) {
    e.preventDefault();
    if (busy || processing) return;
    if (blocking) return viewBill(blocking);
    setError("");
    setBusy(true);
    try {
      if (problem) throw problem;
      if (sharing) {
        await save({ ...db, agreements: db.agreements.map(a => a.id === item.id ? { ...a, portal: null } : a) });
      } else {
        const data = kind === "Reimbursement" ? reimbursement(db, item, v.agreement, v.due, actor)
          : kind === "Void expense" ? voidExpense(db, item.id, v.reason, actor, today)
          : kind === "Add to inventory" ? inventoryPurchase(db, item, v.title, today, actor)
          : workRecord(db, kind, item, values, actor, today);
        // Every step passes the same checks as saving, so a mistake shows up beside its own fields.
        if (!lastStep) return goTo(step + 1);
        await save(data, guiding);
      }
      close();
    } catch (err) {
      setError(err.name === "QuotaExceededError" ? "Storage full. Remove photos and try again." : err.message);
    } finally { setBusy(false); }
  }
  const title = expense && !item.id && action.defaults?.request ? "Add cost" : action.defaults?.split ? "Split cost"
    : request || expense ? (item.id ? "Edit " : "Add ") + kind.toLowerCase() : kind;
  return <dialog ref={dialog} aria-labelledby="work-heading" className={styles.dialog}
    closedby={request || expense ? "any" : undefined}
    onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
    <header><h2 id="work-heading">{tr(title)}</h2><button disabled={busy} aria-label={tr("Close")} onClick={close}><X /></button></header>
    <form onSubmit={submit}>
      {sharing ? <>
        <strong>{names[item.id]}</strong>
        <p>{tr("Anyone with this link can submit and track requests. Share privately. It expires in 90 days or when the rental ends.")}</p>
      </> : kind === "Reimbursement" ? <>
        <p>{item.title} · <strong>{money(item.share, item.currency)}</strong></p>
        {select("agreement", "Agreement", leases, false, item.agreement)}
        {input("due", "Due date", "date", true)}
        <p>{tr("Confirm to charge this tenant a separate bill.")}</p>
      </> : kind === "Void expense" ? <>
        <p>{item.title} · <strong>{money(item.amount, item.currency)}</strong></p>
        {blocking ? <p>{tr("Cancel the linked bill before voiding this expense.")}</p> : <>
          <p>{tr("Voiding removes this expense from all totals. The record stays in the list.")}</p>
          {input("reason", "Correction reason", "text", true)}
        </>}
      </> : kind === "Add to inventory" ? <>
        <p>{tr(item.agreement ? "Handover inventory" : "Room inventory template")} · {names[item.agreement || item.room]}</p>
        {input("title", "Item name", "text", true)}
      </> : <>
        {guiding && <>
          <SetupSteps step={step} labels={guideSteps} />
          <div className={"demo-tip " + styles.guide}>
            <p ref={tip} tabIndex={-1}>{tr(guideTips[step])}</p>
            <button type="button" disabled={busy} onClick={() => goTo(null)}>{tr("Show all fields")}</button>
          </div>
        </>}
        {shows(0) && input("title", "Title", "text", true)}
        {invoice && <p className="hint">{tr("This is the provider’s invoice for a bill you split between tenants.")}</p>}
        {request ? shows(0) && select("agreement", "Tenant", tenants, !!item.id && !item.agreement, fixed) : <div className={styles.grid}>
          {select("property", "Property", db.properties, false, fixed)}
          {select("room", "Room", rooms, true, fixed)}
        </div>}
        {!!requests.length && select("request", "Request", requests, true)}
        <div className={styles.grid}>
          {shows(0) && select("category", "Category", request ? categories : expenseCategories)}
          {request && shows(1) && <>
            {select("priority", "Priority", ["Low", "Normal", "High", "Urgent"])}
            {input("date", "Request date", "date", true)}
            {input("due", "Work due date", "date")}
            {input("assignee", "Assigned to")}
          </>}
          {expense && input("supplier", "Supplier")}
        </div>
        {shows(2) && <label>{tr(request ? "Add note" : "Description")}<textarea name="description" maxLength={2000} value={v.description || ""}
          onChange={e => update({ description: e.target.value })} /></label>}
        {expense && <>
          {amount("amount", "Amount")}
          {choosing && costSplit()}
          {showRental && <div className={styles.grid}>
            {select("tenant", "Tenant", db.tenants, true, fixed)}
            {select("agreement", "Agreement", leases, true, fixed)}
          </div>}
          {alone && check("direct", "Tenant pays supplier directly")}
          {invoice && check("paid", "Paid")}
          <div className={styles.grid}>
            {invoice && !v.paid ? input("due", "Invoice due date (optional)", "date")
              : input("date", direct || responsibility === "Landlord" ? "Payment date" : "Landlord payment date", "date", true)}
            {billing && input("billDue", "Tenant bill due", "date", true)}
            {!v.request && !v.bill && select("repeat", "Repeats (optional)", repeats, true)}
          </div>
          {v.repeat && <p className="hint">{tr("You’ll be reminded to record the next one. Nothing is added automatically.")}</p>}
          {bill ? <p className="hint">{tr(billing ? "This cost is already on a bill. Saving updates that bill too."
            : "This cost is already on a bill. Saving cancels that bill.")}</p>
            : billing ? <p className="hint">{tr(several ? "Saving also adds each tenant’s share to Bills. It stays unpaid until you record their payment there."
            : "Saving also adds the tenant’s share to Bills. It stays unpaid until you record their payment there.")}</p>
            : !!payers.length && !direct && !v.agreement && !fixed &&
              <p className="hint">{tr("Choose an agreement to bill the tenant.")}</p>}
        </>}
        {shows(2) && <>
          <h3>{tr(expense ? "Receipts" : "Photos")}</h3>
          <Photos item={{ ...v, name: v.title }} {...{ update, processing, setProcessing }} />
        </>}
      </>}
      <footer>
        {error && <p role="alert">{tr(error)}</p>}
        {step ? <button type="button" disabled={busy} onClick={() => goTo(step - 1)}>{tr("Back")}</button>
          : <button type="button" disabled={busy} onClick={close}>{tr("Cancel")}</button>}
        {/* The second half of a double click would skip a step, or save before the last one is read. */}
        <button className="primary" data-practice={prompt === "next" || undefined} disabled={busy || processing || (kind === "Reimbursement" && !leases.length)}
          onClick={e => { if (guiding && e.detail > 1) e.preventDefault(); }}>{tr(!lastStep ? "Continue" : sharing
          ? "Revoke link" : kind === "Reimbursement" ? "Confirm" : blocking ? "View bill" : kind === "Void expense" ? kind : "Save")}</button>
      </footer>
    </form>
  </dialog>;
}
