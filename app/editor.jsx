import { calendarDate as date, tr, chargeName } from "./i18n.mjs";
import { validationMessage, LanguageSelector } from "./language";
import { CurrencyPicker } from "./currency-controls";
import { CurrencyInput } from "./currency-input";
import { SetupSteps } from "./onboarding";
import { ItemEditor, ItemList, ReturnEditor, SettlementInventory } from "./handover.jsx";
import { initialHandover, previousInventory, validateItems } from "./handover.mjs";
import { useState, useRef, useLayoutEffect } from "react";
import { moveInBalance, moveInEntries, allocationSummary, billDefaults, checkBillChange, occupancyShares, roomOptions, settlement, validateRoom } from "./rental-workflows.mjs";
import { X } from "lucide-react";
import { cancelAgreement, validateAgreement } from "./record-lifecycle.mjs";
import { viewingRequests, acceptViewing, isOpen, workRecord } from "./work.mjs";
import {
  types,
  frequencies,
  money as formatAmount,
  split,
  overlaps,
  ledger,
  sum,
  add,
  schedule,
} from "./ledger.mjs";

import { currencyLocked, currencies, countryCurrencies, choices as currencyChoices, scale, minorUnits, decimal } from "./currency.mjs";

export default function Editor({
  actor,
  defaultCurrency,
  reportingCurrency,
  action,
  guidedPayment,
  practiceHint,
  setupStep,
  skipAgreement,
  progress,
  close,
  db,
  save,
  today,
  names,
  accounts,
  horizon,
}) {
  const { kind: k, item: x = {}, defaults = {} } = action;
  const [processing, setProcessing] = useState(false);
  const creditAmount = id => id ? decimal(accounts.credits[id], db.agreements.find(a => a.id === id).currency) : "";
  const [v, setValues] = useState(() => {
      if (k === "Record both payments") return {};
      if (k === "Refund credit") return { ...defaults, amount: creditAmount(defaults.agreement) };
      if (k === "Property") return { currency: defaultCurrency, ...x };
      if (k === "Edit conversion") return {
        conversionMode: x.fx?.actual != null ? "Actual amount" : x.fx ? "Manual rate" : "Automatic",
        quote: x.fx?.currency, rate: x.fx?.rate,
        actual: x.fx?.actual != null ? decimal(x.fx.actual, x.fx.currency) : "",
      };
      if (k === "Bill" && x.id) return billDefaults(x);
      if (k === "Settle deposit") return { deduction: "0" };
      if (k === "Change rent") {
        const last = x.terms.at(-1);
        return {
          start: last.start >= today ? add(last.start, 1) : today,
          frequency: last.frequency,
        };
      }
      if (k === "End agreement") return { end: x.end || today };
      if (k === "Agreement")
        return {
          ...defaults,
          room: defaults.room || onlyRoom(defaults.property, defaults.start || today),
          tenant: defaults.tenant || (db.tenants.some(t => !t.archived) ? "" : "new"),
          sharing: !defaults.renewal ? ""
            : types.every(t => defaults[t] === "Included") ? "included"
            : types.every(t => defaults[t] === "Not applicable") ? "no" : "yes",
          start: defaults.start || today,
        };
      return { ...defaults, ...x };
    }),
    [compact, setCompact] = useState(k === "Payment" && !!defaults.target),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [preview, setPreview] = useState(null);
  // Keep each room's in-progress handover separate when the selection changes.
  const draftKey = k === "Agreement" ? v.room : k;
  const renewal = defaults.renewalId && db.agreements.find(a => a.id === defaults.renewalId && !a.cancelled);
  const roomById = id => db.rooms.find(room => room.id === id);
  const [drafts, setDrafts] = useState(() => new Map([[draftKey, k === "Agreement"
    ? initialHandover(roomById(v.room), renewal)
    : { items: (k === "Room" ? x.inventoryTemplate : x.inventory) ?? [] }]]));
  const { items, source, edited } = drafts.get(draftKey);
  function setItems(change, source) {
    setDrafts(current => {
      const before = current.get(draftKey).items;
      const next = typeof change === "function" ? change(before) : change;
      return new Map(current).set(draftKey, { items: next, source, edited: true });
    });
  }
  const handover = useRef(null);
  useLayoutEffect(() => {
    if (handover.current && items.length) handover.current.open = true;
  }, [draftKey]);
  const ref = useRef();
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.scrollTop = 0;
    if (preview) {
      dialog.querySelector("h2").focus();
      return;
    }
    const first =
      dialog.querySelector("input:invalid, select:invalid") ||
      dialog.querySelector("form input:not([type=hidden]), form select");
    first?.focus({ preventScroll: true });
    if (first?.type === "number" || first?.hasAttribute("data-amount")) first.select();
  }, [preview]);
  const transactionForm = ["Payment", "Deposit", "Refund credit"].includes(k);
  const locked = k === "Property" && x.id && currencyLocked(db, x.id);
  const currency = (transactionForm ? db.agreements.find(a => a.id === v.agreement)?.currency
    : db.properties.find(p => p.id === v.property)?.currency || x.currency) || defaultCurrency;
  const money = n => formatAmount(n, currency);
  const parseAmount = s => minorUnits(s, currency);
  const unit = scale(currency);
  function onlyRoom(property, start, end) {
    const available = roomOptions(db, property, start, end).filter(option => !option[2]);
    return available.length === 1 ? available[0][0] : "";
  }
  const change = e => updateField(e.target);
  function updateField({ name, value, checked, type }) {
    const next = { ...v, [name]: type === "checkbox" ? checked : value };
    if (name === "country" && !locked && currencies.includes(countryCurrencies[value]))
      next.currency = countryCurrencies[value];
    if (name === "property" && currency !== db.properties.find(p => p.id === value)?.currency) {
      delete next.amount;
      delete next.deposit;
      for (const a of db.agreements) delete next["part" + a.id];
    }
    if (["agreement", "kind", "quote", "target", "amount", "date"].includes(name)) {
      delete next.rate;
      delete next.actual;
      if (name === "agreement") delete next.quote;
    }
    if (k === "Room" && name === "name") delete next.wholeProperty;
    if (k === "Bill" && ["property", "kind"].includes(name)) {
      for (const a of db.agreements) delete next["share" + a.id];
    }
    if (k === "Agreement" && name === "property")
      next.room = onlyRoom(value, next.start, next.end);
    if (k === "Agreement" && next.room !== v.room && !drafts.has(next.room)) {
      const draft = initialHandover(roomById(next.room), renewal);
      setDrafts(current => new Map(current).set(next.room, draft));
    }
    if (transactionForm && ["agreement", "kind"].includes(name)) {
      delete next.target;
      delete next.amount;
    }
    if (k === "Refund credit" && name === "agreement") next.amount = creditAmount(value);
    if (name === "target" && value !== "auto") {
      const charge = accounts.charges.find((c) => c.id === value);
      next.amount = !charge
        ? ""
        : k === "Deposit"
          ? Math.min(charge.left, accounts.held[v.agreement]) / unit
          : charge.left / unit;
    }
    setError("");
    setValues(next);
  }
  const agreementStep = practiceHint && k === "Agreement" && !preview && (
    !v.tenant ? "tenant" : v.tenant === "new" && !v.name?.trim() ? "name"
      : !(Number(v.amount) > 0) ? "amount" : !v.sharing ? "sharing" : "review"
  );
  function field(
    name,
    label,
    type = "text",
    value = v[name],
    optional = false,
  ) {
    const props = {
      name,
      value: k === "Room" && name === "name" && v.wholeProperty ? tr("Whole property")
        : v[name] ?? (name === "depositType" ? tr("Security") : value) ?? "",
      required: !optional,
      onChange: change,
    };
    if (compact && ["agreement", "kind", "target"].includes(name)) {
      return <input type="hidden" name={name} value={props.value} />;
    }
    return (
      <label key={name} data-prompt={agreementStep === name || undefined}>
        {tr(label, { currency })}
        {Array.isArray(type) ? (
          <select {...props}>
            <option value="" disabled={!optional}>
              {tr("Select…")}
            </option>
            {type.map((t) => {
              const [id, text, disabled] = typeof t === "string" ? [t, t] : t;
              return (
                <option key={id} value={id} disabled={disabled}>
                  {typeof t === "string" ? tr(text) : text}
                </option>
              );
            })}
          </select>
        ) : type === "number" ? (
          <CurrencyInput {...props} currency={currency} />
        ) : (
          <input
            {...props}
            type={type}
            autoFocus={k === "Agreement" && name === "name" && !!v.tenant}
            {...(name === "date" || name === "providerDate" ? { max: today } : {})}
          />
        )}
      </label>
    );
  }
  const choices = (xs) => xs.map((r) => [r.id, names[r.id]]);
  const properties = db.properties.filter((p) => !p.archived);
  const property = field("property", "Property", choices(properties));
  const dates = (
    <>
      {field("start", "Period starts", "date")}
      {field("end", "Period ends", "date")}
    </>
  );
  const amount = field("amount", "Amount ({{currency}})", "number");
  const due = field("due", "Due date", "date");
  const note = field("note", "Note (optional)", "text", "", true);
  const terms = (
    <>
      {amount}
      {field("frequency", "Rent frequency", frequencies, "Monthly")}
      {field(
        "due",
        "First due date",
        "date",
        (v.timing || (x.advance === false ? "In arrears" : "In advance")) ===
          "In advance"
          ? v.start
          : "",
      )}
    </>
  );
  const agreement = field(
    "agreement",
    "Tenant and room",
    db.agreements
      .filter(a => !a.cancelled && (k !== "Payment" || !defaults.property ||
        db.rooms.some(r => r.id === a.room && r.property === defaults.property)))
      .map(a => [a.id, names[a.id] + " · " + tr("From") + " " + date(a.start)]),
  );
  const quote = v.quote || (reportingCurrency !== currency && reportingCurrency
    ? reportingCurrency : currency === "USD" ? "EUR" : "USD");
  const conversion = (k === "Edit conversion" || (k === "Deposit" && v.agreement)) && <>
    {field("conversionMode", "Exchange rate", ["Automatic", "Actual amount", "Manual rate"], "Automatic")}
    {v.conversionMode && v.conversionMode !== "Automatic" && <>
      <CurrencyPicker name="quote" label={tr("Reporting currency")} value={quote} exclude={currency}
        onSelect={value => updateField({ name: "quote", value })} />
      {v.conversionMode === "Actual amount" ?
        <label>{tr("Actual amount")} ({quote})
          <CurrencyInput currency={quote} name="actual" required value={v.actual ?? ""} onChange={change} />
        </label> :
        <label>1 {currency} = {tr("Manual rate")} ({quote})
          <input type="number" name="rate" required step="any" min="0.000000000001" max="1000000000"
            value={v.rate ?? ""} onChange={change} />
        </label>}
    </>}
  </>;
  const creditors = db.agreements.filter(a => accounts.credits[a.id] > 0);
  const paymentDetails = (
    <>
      {field("date", "Transaction date", "date", today)}
      {!(k === "Deposit" && ["Deducted", "Applied"].includes(v.kind)) &&
        field(
          "method",
          "Method",
          ["Bank transfer", "Cash", "Card", "Check", "Other"],
          "Bank transfer",
        )}
    </>
  );
  const transaction = <>{amount}{paymentDetails}{conversion}</>;
  const targets = accounts.charges
    .filter(
      (c) =>
        c.agreement === v.agreement &&
        c.left &&
        (k === "Deposit" || c.type === (v.kind || "Rent")),
    )
    .map((c) => [
      c.id,
      chargeName(c) + " · " + tr("Due") + " " + date(c.due) + " · " + money(c.left),
    ]);
  const eligible = db.agreements.filter(
    (a) =>
      !a.cancelled && db.rooms.some((r) => r.id === a.room && r.property === v.property) &&
      a.arrangements[v.kind] === "Shared" &&
      (!v.start || !v.end || overlaps(a, v)),
  );
  const override = field(
    "override",
    "Final rent override ({{currency}}, optional)",
    "number",
    x.override == null ? "" : x.override / unit,
    true,
  );
  const needsTarget =
    (k === "Payment" && v.kind === "Bill") ||
    (k === "Deposit" && v.kind === "Applied");
  const noTargets = needsTarget && v.agreement && !targets.length;
  const rooms = k === "Agreement" ? roomOptions(db, v.property, v.start, v.end) : [];
  const unavailable = rooms.some(([id, , blocked]) => id === v.room && blocked);
  const contact = <>
    {field("name", "Tenant's full name")}
    {field("email", "Email (optional)", "email", v.email, true)}
    {field("phone", "Phone (optional)", "tel", v.phone, true)}
    {field("occupation", "Occupation (optional)", "text", v.occupation, true)}
  </>;
  const target = compact && accounts.charges.find((c) => c.id === v.target);
  const held = accounts.held[v.agreement] || 0;
  const after = held + Math.round(Number(v.amount || 0) * unit) *
    (["Returned", "Deducted", "Applied"].includes(v.kind) ? -1 : 1);
  const refund = (accounts.held[x.id] || 0) - Math.round(Number(v.deduction || 0) * unit);
  const unsettled = k === "Settle deposit"
    ? sum(accounts.charges.filter(c => c.agreement === x.id), "left") : 0;
  const agreementTips = agreementStep && {
    tenant: practiceHint,
    name: tr("Enter a name, such as Alex Morgan."),
    amount: tr("Check the dates and enter a rent amount, such as {{amount}}.", { amount: money(900 * unit) }),
    sharing: tr("Choose No separate bills for this example."),
    review: tr("Select {{action}}.", { action: tr("Review") }),
  };
  const both = k === "Record both payments" && moveInBalance(x, accounts);
  const template = (k === "Agreement" || k === "Manage inventory") && roomById(v.room)?.inventoryTemplate;
  const canReuse = !edited && !items.length && !template?.length && (k === "Agreement" || k === "Manage inventory");
  const itemEditor = <ItemEditor key={draftKey} {...{ items, setItems, processing, setProcessing, template, source }}
    roomMode={k === "Room"}
    previous={canReuse && previousInventory(db.agreements.filter(a => !a.cancelled), v.room, v.start)} />;
  const viewing = k === "Agreement" ? viewingRequests(db, v.room, v.tenant) : [];
  const outstandingWork = db.requests.filter(r => r.agreement === x.id && isOpen(r));
  const forms = {
    "Record both payments": both && <>
      <p><strong>{names[x.id]}</strong></p>
      <p>{tr("Deposit")} · {money(both.deposit)}</p>
      <p>{tr("First rent payment")} · {money(both.rent.left)}</p>
      <strong>{tr("Total remaining")} · {money(both.total)}</strong>
      <p className="hint">{tr("Use one date and method for both payments. Two separate records will be saved.")}</p>
      {paymentDetails}
    </>,
    "Settle deposit": <>
      <p>{tr("Held")} {money(accounts.held[x.id] || 0)} {tr("· Settlement date")} {date(today)}</p>
      <SettlementInventory items={x.inventory} useReason={Number(v.deduction) > 0 && !v.reason
        ? reason => setValues({ ...v, reason }) : null} />
      {unsettled > 0 && <p className="demo-tip">{tr("Unpaid charges of {{amount}} will remain after settlement. To cover them, close this form and choose Manage deposit → Applied.", { amount: money(unsettled) })}</p>}
      <p className="hint">{tr("Apply any amount toward unpaid charges before settling. Confirm only after returning the remaining funds.")}</p>
      {field("deduction", "Deduction ({{currency}})", "number", "0", true)}
      {Number(v.deduction) > 0 && field("reason", "Deduction reason")}
      {refund > 0 && field("method", "Return method", ["Bank transfer", "Cash", "Card", "Check", "Other"], "Bank transfer")}
      {field("reference", "Reference (optional)", "text", "", true)}
      {refund < 0 ? <p role="alert">{tr("Deduction exceeds the held balance.")}</p> :
        <p>{tr("Return")} {money(refund)} {tr("· Remaining held")} {money(0)}</p>}
    </>,
    "Cancel agreement": <>
      <p>{names[x.id]} · {date(x.start)}</p>
      <p>{tr("This releases the room and removes scheduled charges. The agreement stays in history.")}</p>
      {field("reason", "Cancellation reason")}
    </>,
    "Cancel bill": <>
      <p>{x.label || tr(x.kind)} · {names[x.property]} · {money(x.amount || 0)}</p>
      <p>{tr("Cancellation removes the charges from all balances and keeps the bill in the cancelled list.")}</p>
      {db.expenses.some(e => e.bill === x.id && !e.voided) && <p>{tr("The provider expense stays. Void it in Expenses if you no longer owe it.")}</p>}
      {field("reason", "Cancellation reason")}
    </>,
    "Refund credit": <>
      {field("agreement", "Tenant and room", creditors.map(a => [a.id, names[a.id] + " · " + formatAmount(accounts.credits[a.id], a.currency)]))}
      <p className="hint">{tr("Record money you returned after a tenant overpaid rent. It lowers rent received on the refund date.")}</p>
      {amount}
      {paymentDetails}
      {field("reference", "Reference (optional)", "text", "", true)}
      {note}
    </>,
    "Edit conversion": <><p>{names[x.agreement]} · {money(x.amount)} · {date(x.date)}</p>{conversion}</>,
    Property: (
      <>
        {field("name", "Property name")}
        {field("address", "Address")}
        {k === "Property" && <>
          {field("country", "Country (optional)", currencyChoices("region"), "", true)}
          {locked ? <p className="hint">{tr("Currency")} · {x.currency} · {tr("Locked after the first agreement, bill, request or expense.")}</p>
            : <CurrencyPicker name="currency" label={tr("Currency")} value={v.currency}
                onSelect={value => updateField({ name: "currency", value })} />}
        </>}
        {!x.id && <>
          {field("layout", "Rental type", [["rooms", tr("Multiple rooms")], ["whole", tr("Entire property")]], "rooms")}
          <p className="hint">{v.layout === "whole"
            ? tr("We’ll create one unit named Whole property.")
            : tr("Add rooms individually after saving this property.")}</p>
        </>}
      </>
    ),
    Room: (
      <>
        {x.id ? null : property}
        {field("name", "Room name")}
        <details className="arrangements">
          <summary>{tr("Room inventory template")} ({items.length})</summary>
          {itemEditor}
        </details>
      </>
    ),
    Tenant: contact,
    Agreement: (
      <>
        <h3>{tr("Tenant and location")}</h3>
        <div className="pair">
          {property}
          {field("room", "Room", rooms)}
        </div>
        {v.property && !rooms.length && <p className="hint">{tr("Add a room in Properties first.")}</p>}
        {(unavailable || (rooms.length > 0 && rooms.every(option => option[2]))) &&
          <p className="hint">{tr("No availability for {{room}} on the selected dates. Change the dates or choose another location.", { room: unavailable ? names[v.room] : tr("these rooms") })}</p>}
        {field("tenant", "Tenant", [["new", tr("+ Create new tenant")], ...choices(db.tenants.filter(t => !t.archived))])}
        {v.tenant === "new" && <div className="new-contact">
          {contact}
          <p className="hint">{tr("This contact will be saved when you confirm the agreement.")}</p>
        </div>}
        {!!viewing.length && <div className="new-contact">
          <h3>{tr("Link viewing requests")}</h3>
          {viewing.map(r => <label key={r.id + v.tenant} className="check">
            <input type="checkbox" name={"work-" + r.id} defaultChecked={!!r.tenant && r.tenant === v.tenant}/>
            {r.title} · {r.contact || names[r.tenant]} {r.conditional && tr("Conditional on renting")}
          </label>)}
        </div>}
        <h3>{tr("Rental terms")}</h3>
        <div className="pair">
          {field("start", "Move-in", "date", today)}
          {field("end", "Move-out (optional)", "date", "", true)}
        </div>
        <div className="pair">
          {terms}
          {field(
            "timing",
            "Rent timing",
            ["In advance", "In arrears"],
            "In advance",
          )}
        </div>
        <h3>{tr("Deposit")}</h3>
        <div className="pair">
          {field("deposit", "Deposit required ({{currency}})", "number", 0, true)}
          {field("depositType", "Deposit type", "text", "Security")}
        </div>
        <h3>{tr("Utilities and bills")}</h3>
        {field("sharing", "How are bills handled?", [
          ["no", tr("No separate bills")],
          ["included", tr("All included in rent")],
          ["yes", tr("Share all bills or customize by type")],
        ])}
        {v.sharing === "yes" && <>
          <p className="hint">{tr("Only shared bills can be split with this tenant. Check each selection before confirming.")}</p>
          {types.map(t => field(t, t, ["Shared", "Included", "Not applicable"], "Shared"))}
        </>}
        <details className="arrangements" ref={handover}>
          <summary>{tr("Handover inventory")} · {items.length || tr("Optional")}</summary>
          {v.room ? itemEditor : <p className="hint">{tr("Select a room first.")}</p>}
        </details>
      </>
    ),
    "Manage inventory": itemEditor,
    "Check returns": <ReturnEditor {...{ items, setItems }} />,
    "Change rent": (
      <>
        {field("start", "Effective date", "date", today)}
        {terms}
      </>
    ),
    "End agreement": (
      <>
        {!!outstandingWork.length && <div className="demo-tip"><strong>{tr("Open requests")}</strong>
          {outstandingWork.map(r => <p key={r.id}>{r.title} · {tr(r.status)} {date(r.due)}</p>)}
        </div>}
        {field("end", "Last occupied day", "date", x.end || today)}
        {override}
        <ReturnEditor {...{ items, setItems }} />
      </>
    ),
    Bill: (
      <>
        {defaults.duplicate && <p className="hint">{tr("Copied to next month. Check the dates, amount and participating tenants.")}</p>}
        {property}
        {field("kind", "Bill type", types)}
        {v.kind === "Custom" && field("label", "Custom bill name")}
        {amount}
        <div className="pair">{dates}</div>
        {due}
        {field("split", "Allocation", ["Equal", "Manual", "Occupancy days"], "Equal")}
        {v.split === "Occupancy days" && <p className="hint">{tr("Each tenant pays in proportion to their occupied days in this period, including move-in and move-out days.")}</p>}
        <h3>{tr("Participating tenants")}</h3>
        {!eligible.length && (
          <p>
            {v.property && v.kind
              ? tr("No tenants share this bill for the selected dates. Check the period and bill arrangements.")
              : tr("Select a property and bill type to see eligible tenants.")}
          </p>
        )}
        {eligible.map((a) => (
          <div key={a.id}>
            <label className="check">
              <input
                type="checkbox"
                name={"share" + a.id}
                checked={!!v["share" + a.id]}
                onChange={change}
              />
              {names[a.id]} · {date(a.start)} {tr("to")} {date(a.end) || tr("ongoing")}
            </label>
            {v.split === "Manual" &&
              v["share" + a.id] &&
              field("part" + a.id, "Share ({{currency}})", "number")}
          </div>
        ))}
        {!x.id && <>
          <h3>{tr("Your payment to the provider")}</h3>
          <p className="hint">{tr("Money you collect from tenants only covers this cost if the provider’s invoice is recorded as an expense too.")}</p>
          {field("provider", "Have you paid the provider?", [
            ["paid", tr("Yes, record it as paid")], ["unpaid", tr("Not yet, record it as unpaid")], ["none", tr("No provider invoice")],
          ])}
          {["paid", "unpaid"].includes(v.provider) && <div className="pair">
            {field("providerAmount", "Provider invoice ({{currency}})", "number", v.amount)}
            {v.provider === "paid" ? field("providerDate", "Payment date", "date", today)
              : field("providerDue", "Invoice due date (optional)", "date", "", true)}
          </div>}
        </>}
      </>
    ),
    Payment: (
      <>
        {target && (
          <div className="payment-context">
            <div>
              <strong>{names[v.agreement]}</strong>
              <p>
                {chargeName(target)} · {tr("Due")} {date(target.due)} ·{" "}
                {money(target.left)}
              </p>
            </div>
            <button type="button" onClick={() => setCompact(false)}>
              {tr("Change")}
            </button>
          </div>
        )}
        {agreement}
        {field("kind", "Payment type", ["Rent", "Bill"], "Rent")}
        {noTargets ? (
          <p className="hint">{tr("This agreement has no unpaid bills.")}</p>
        ) : (
          <div>
            {field(
              "target",
              "Allocate to",
              (v.kind === "Bill"
                ? []
                : [["auto", tr("Oldest rent first, then future rent")]]
              ).concat(targets),
              v.kind === "Bill" ? "" : "auto",
            )}
          </div>
        )}
        {transaction}
        {(v.kind || "Rent") === "Rent" && (!v.target || v.target === "auto") &&
          <p className="hint">{tr("Payments covering multiple periods or leaving credit are reviewed before saving.")}</p>}
        {note}
      </>
    ),
    Deposit: (
      <>
        {agreement}
        {v.agreement && (
          <p className="hint">
            {tr("Currently held")} <strong>{money(accounts.held[v.agreement])}</strong>
          </p>
        )}
        {field(
          "kind",
          "Transaction",
          ["Received", "Returned", "Deducted", "Applied"],
          "Received",
        )}
        {noTargets ? (
          <p className="hint">
            {tr("There are no outstanding charges for this agreement.")}
          </p>
        ) : (
          v.kind === "Applied" && (
            <div key={v.agreement}>
              {field("target", "Outstanding charge", targets)}
            </div>
          )
        )}
        {transaction}
        {v.agreement && <p className="payment-context">{tr("Balance after transaction")} <strong>{money(after)}</strong></p>}
        {(!v.kind || v.kind === "Received") &&
          field("heldAt", "Held at (optional)", "text", "", true)}
        {field("reference", "Reference (optional)", "text", "", true)}
        {v.kind === "Deducted" ? field("note", "Reason") : note}
      </>
    ),
    "Void transaction": (
      <>
        <p>
          {tr("Void {{amount}} from {{date}}? The original entry stays in history.", { amount: money(x.amount), date: date(x.date) })}
        </p>
        {field("reason", "Correction reason")}
      </>
    ),
  };
  async function submit(e) {
    e.preventDefault();
    if (processing || busy) return;
    const f = Object.fromEntries(new FormData(e.target));
    if (f.occupation) f.occupation = f.occupation.trim();
    for (const input of e.target.querySelectorAll("input[data-amount]")) {
      f[input.name] = input.dataset.amount;
    }
    setError("");
    try {
      if (unavailable) throw Error("Select a room available for the full stay.");
      if (preview) {
        setBusy(true);
        await save(preview.data, preview.allocation);
        close();
        return;
      }
      if (k === "Cancel agreement") {
        const row = cancelAgreement(db, x.id, f.reason, today);
        const data = { ...db, agreements: db.agreements.map(a => a.id === x.id ? row : a) };
        ledger(data, horizon);
        setPreview({ data, summary: () => [tr("Cancel agreement"), names[x.id], date(x.start), row.cancelReason] });
        return;
      }
      if (both) {
        const rows = moveInEntries(x, accounts, f);
        const data = { ...db, entries: [...db.entries, ...rows] };
        const result = ledger(data, horizon);
        setBusy(true);
        await save(data, result.entries.find(e => e.id === rows[1].id));
        close();
        return;
      }
      let table = {
        Property: "properties",
        Room: "rooms",
        Tenant: "tenants",
        Agreement: "agreements",
        Bill: "bills",
        "Cancel bill": "bills",
        Payment: "entries",
        Deposit: "entries",
        "Change rent": "agreements",
        "End agreement": "agreements",
        "Manage inventory": "agreements",
        "Check returns": "agreements",
        "Refund credit": "entries",
        "Void transaction": "entries",
        "Edit conversion": "entries",
      }[k];
      if (k === "Settle deposit") {
        const rows = settlement(x, accounts.held[x.id], today, f).map((r, i) => ({
          ...r, currency, id: crypto.randomUUID(), created: Date.now() + i,
        }));
        const data = { ...db, entries: [...db.entries, ...rows] };
        ledger(data, horizon);
        setPreview({ data, summary: () => [...rows.map(r =>
          tr(r.kind) + " · " + money(r.amount) + " · " + (r.note || tr(r.method))), tr("Remaining held") + " " + money(0)] });
        return;
      }
      if (table === "bills" && x.id) checkBillChange(x, db.entries);
      const id = x.id || crypto.randomUUID();
      const newTenant = k === "Agreement" && f.tenant === "new"
        ? { id: crypto.randomUUID(), name: f.name.trim(), phone: f.phone, email: f.email, occupation: f.occupation } : null;
      let row = { ...x, ...f, id },
        summary = null;
      if (k === "Room") {
        row.inventoryTemplate = validateItems(items);
        row.name = row.name.trim();
        if (v.wholeProperty) row.name = x.name;
        else delete row.wholeProperty;
        validateRoom(db.rooms, row);
      }
      if (k === "Property") delete row.layout;
      if (f.amount) row.amount = parseAmount(f.amount);
      if (f.end && f.end < f.start)
        throw Error("End must be on or after start.");
      if (k === "Agreement" || k === "Change rent") {
        const term = {
          start: f.start,
          due: f.due,
          frequency: f.frequency,
          amount: row.amount,
        };
        if (k === "Agreement")
          row = {
            id,
            inventory: validateItems(items),
            room: f.room,
            tenant: newTenant?.id || f.tenant,
            start: f.start,
            end: f.end,
            advance: f.timing === "In advance",
            depositType: v.depositType ?? "Security",
            deposit: parseAmount(f.deposit || "0"),
            arrangements: Object.fromEntries(types.map((t) => [
              t, f.sharing === "no" ? "Not applicable" : f.sharing === "included" ? "Included" : f[t],
            ])),
            terms: [term],
          };
        else {
          if (
            f.start < today ||
            f.start <= x.terms.at(-1).start ||
            (x.end && f.start > x.end)
          )
            throw Error(
              "Choose today or later, after the latest term and within the agreement.",
            );
          row = { ...x, terms: [...x.terms, term], override: null };
        }
      }
      if (k === "Agreement" && f.sharing === "yes" &&
          !types.some((t) => row.arrangements[t] === "Shared"))
        throw Error("Choose at least one shared bill or select No.");
      if (k === "End agreement") {
        if (f.end < x.terms.at(-1).start)
          throw Error("End cannot precede the latest term.");
        row.override = f.override === "" ? null : parseAmount(f.override);
      }
      const inventoryOnly = k === "Manage inventory" || k === "Check returns";
      if (inventoryOnly || k === "End agreement") row.inventory = validateItems(items);
      if (table === "agreements" && !inventoryOnly) {
        validateAgreement(newTenant ? { ...db, tenants: [...db.tenants, newTenant] } : db, row, today);
        row.currency = currency;
        if (
          db.agreements.some(
            (a) => a.id !== id && a.room === row.room && overlaps(a, row),
          )
        )
          throw Error("This room already has an agreement for those dates.");
        summary = () => schedule(
          row,
          [horizon, row.end || "", add(f.start || row.start, 365)]
            .sort()
            .at(-1),
        )
          .filter((c) => k !== "Change rent" || c.end >= add(f.start, -1))
          .map(
            (c) =>
              date(c.start) +
              " – " +
              date(c.end) +
              " · " + tr("Due") + " " +
              date(c.due) +
              " · " +
              money(c.amount) +
              " " +
              c.calculation,
          );
      }
      if (k === "Change rent" || k === "End agreement") {
        const last = x.terms.at(-1);
        const periods = summary;
        summary = () => [
          tr("Previous rent ·") + " " +
            money(last.amount) +
            " " +
            tr(last.frequency) +
            " · " +
            (x.end ? tr("Ends") + " " + date(x.end) : tr("Ongoing")),
          ...periods(),
        ];
      }
      if (k === "Cancel bill") {
        row = { ...x, cancelled: today, cancelReason: f.reason.trim() };
        summary = () => [tr("Cancel") + " " + (x.label || tr(x.kind)) + " · " + money(x.amount), row.cancelReason];
      }
      if (k === "Bill") {
        const participants = eligible.filter(a => f["share" + a.id]);
        const shares = f.split === "Occupancy days"
          ? occupancyShares(row.amount, participants, f.start, f.end)
          : split(row.amount, participants.map((a) => ({
              agreement: a.id,
              amount:
                f.split === "Manual" ? parseAmount(f["part" + a.id]) : undefined,
            })),
        );
        row = {
          id,
          property: f.property,
          currency,
          start: f.start,
          end: f.end,
          due: f.due,
          kind: f.kind,
          label: f.label || "",
          split: f.split,
          amount: row.amount,
          shares,
          ...((x.provider || f.provider === "none") && { provider: "none" }),
        };
        const invoice = ["paid", "unpaid"].includes(f.provider) && parseAmount(f.providerAmount);
        summary = () => [...shares.map(
          (s) => names[s.agreement] + (s.days ? " · " + tr("day", { count: s.days }) : "") + " · " + money(s.amount),
        ), invoice && tr("Expense") + " · " + money(invoice) + " · " + (f.provider === "paid"
          ? tr("Paid") + " " + date(f.providerDate) : tr("Unpaid"))].filter(Boolean);
      }
      if (transactionForm || k === "Edit conversion") {
        if (!transactionForm) row = { ...db.entries.find(e => e.id === x.id) };
        row.currency = currency;
        for (const key of ["conversionMode", "actual", "rate", "quote", "fx"]) delete row[key];
        if (f.conversionMode === "Actual amount") {
          row.fx = { currency: quote, actual: minorUnits(f.actual, quote) };
        } else if (f.conversionMode === "Manual rate") {
          row.fx = { currency: quote, rate: Number(f.rate) };
        }
      }
      if (k === "Void transaction")
        row = { ...x, voided: f.reason.trim(), voidDate: today };
      if (transactionForm) {
        row.created = Date.now();
        if (k === "Refund credit") {
          row.kind = "Refund";
          if (!row.amount || row.amount > accounts.credits[row.agreement])
            throw Error("The refund exceeds the advance credit. Check dates and amounts.");
        }
        if (row.target === "auto") row.target = "";
        if (needsTarget && !row.target)
          throw Error("Choose an outstanding charge.");
        if (
          row.target &&
          row.amount > accounts.charges.find((c) => c.id === f.target).left
        )
          throw Error(
            k === "Payment" && v.kind !== "Bill"
              ? compact
                ? "Select Change, then choose oldest rent first to pay multiple periods."
                : "Amount exceeds this charge. Choose oldest rent first to pay multiple periods."
              : "Amount exceeds this charge’s remaining balance.",
          );
      }
      if (Object.values(f).some((s) => s && !s.trim()))
        throw Error("Please enter a value instead of spaces.");
      const data = {
        ...db,
        [table]: x.id
          ? db[table].map((r) => (r.id === id ? row : r))
          : [...db[table], row],
      };
      if (k === "Bill" && ["paid", "unpaid"].includes(f.provider)) {
        data.expenses = workRecord(data, "Expense", {}, {
          bill: id, property: row.property, title: row.label || tr(row.kind), amount: f.providerAmount,
          category: row.kind === "Custom" ? "Other" : "Utilities", responsibility: "Landlord",
          incurred: row.end < today ? row.end : today, paid: f.provider === "paid", date: f.providerDate, due: f.providerDue,
        }, actor, today).expenses;
      }
      if (newTenant) data.tenants = [...db.tenants, newTenant];
      if (k === "Agreement" && viewing.length) {
        const ids = viewing.filter(r => f["work-" + r.id]).map(r => r.id);
        data.requests = acceptViewing(data, row, ids, actor).requests;
      }
      if (k === "Property" && f.layout === "whole")
        data.rooms = [...db.rooms, { id: crypto.randomUUID(), property: id, name: "Whole property", wholeProperty: true }];
      const result = ledger(data, horizon);
      const entry = k === "Payment" ? result.entries.find(e => e.id === id) : undefined;
      if (entry && !row.target) {
        if (entry.allocations.length > 1 || entry.credit) {
          summary = () => [names[row.agreement] + " · " + money(row.amount) + " · " + date(row.date),
            ...allocationSummary(entry)];
        }
      }
      if (summary) {
        setPreview({ data, summary, row, allocation: entry });
        return;
      }
      setBusy(true);
      const intent = e.nativeEvent.submitter?.value;
      await save(data, entry);
      if (intent === "another") {
        setDrafts(new Map([[draftKey, { items: [] }]]));
        setValues({ property: row.property });
        ref.current.querySelector('[name="name"]').focus();
      } else close(data, intent);
    } catch (err) {
      setError(err.name === "QuotaExceededError" ? "Storage full. Remove photos and try again." : err.message);
    } finally {
      setBusy(false);
    }
  }
  // Keep the reviewed records fixed while formatting their summary in the active language.
  const lines = preview?.summary();
  return (
    <dialog
      ref={ref}
      closedby="any"
      aria-labelledby="editor-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <header>
        <h2 id="editor-title" tabIndex={-1}>
          {preview
            ? tr("Review changes")
            : defaults.renewal ? tr("Renew agreement")
            : defaults.duplicate ? tr("Duplicate bill")
            : k === "Payment"
              ? tr("Record payment")
              : k === "Deposit"
                ? tr("Deposit transaction")
                : ["Property", "Room", "Tenant", "Agreement", "Bill"].includes(
                      k,
                    )
                  ? tr((x.id ? "Edit " : "Add ") + k.toLowerCase())
                  : tr(k)}
        </h2>
        <LanguageSelector />
        <button aria-label={tr("Close")} disabled={busy} onClick={close}>
          <X />
        </button>
      </header>
      <form onInvalid={validationMessage} onSubmit={submit}>
        {defaults.renewal && <p className="hint">{tr("This creates a new agreement. The previous rent history and deposit stay with the original agreement.")}</p>}
        {defaults.assign && <p className="hint">{tr("Setting up a room for {{name}}. Their contact is already saved.", { name: names[defaults.assign] })}</p>}
        {practiceHint && (
          <div className="demo-tip form-guide" role="status">
            <strong>{progress}</strong>
            {skipAgreement && !preview && <button type="button" disabled={busy} onClick={skipAgreement}>{tr("Skip step")}</button>}
            <p>{preview ? tr("Check the agreement details, then select Confirm.")
              : k === "Property" && v.layout === "whole"
                ? tr("Select Save to create the unit automatically.")
                : agreementStep ? agreementTips[agreementStep] : practiceHint}</p>
          </div>
        )}
        {setupStep != null && <SetupSteps step={setupStep} />}
        {setupStep != null && setupStep < 3 && !preview && <p className="demo-tip">
          {tr([
            "Enter a name you’ll recognize and the street address.",
            "Name the room or unit you want to rent out.",
            "Check the room and tenant, set the rent and dates, then choose whether to share bills.",
          ][setupStep])}
        </p>}
        {guidedPayment && v.kind !== "Bill" && (
          <p className="demo-tip">
            <strong>{progress} · {tr("Record a rent payment")}</strong><br />
            {v.agreement !== guidedPayment.agreement || (v.target && v.target !== "auto" && v.target !== guidedPayment.id)
              ? tr("For this step, pay {{amount}} for {{name}} due {{date}}.", {
                name: names[guidedPayment.agreement], amount: formatAmount(guidedPayment.left, guidedPayment.currency), date: date(guidedPayment.due),
              })
              : <>{tr("Keep the full amount or enter a smaller payment.")} {tr("Check the date and payment method, then select Save.")}</>}
          </p>
        )}
        {x.id && names[x.id] && x.terms && (
          <p className="hint">{names[x.id]}</p>
        )}
        <section hidden={!!preview}>{forms[k]}</section>
        {preview && (
          <div className="preview">
            {k === "Agreement" && (
              <>
                <p><strong>{preview.data.tenants.find(t => t.id === preview.row.tenant).name} · {names[preview.row.room]}</strong>
                  <br />{date(preview.row.start)} – {date(preview.row.end) || tr("Ongoing")}</p>
                <p>{money(preview.row.terms[0].amount)} · {tr(preview.row.terms[0].frequency)} · {preview.row.advance ? tr("In advance") : tr("In arrears")}
                  <br />{tr("First due")} {date(preview.row.terms[0].due)}
                  <br />{money(preview.row.deposit)} {tr("deposit ·")} {preview.row.depositType === "Security" ? tr("Security") : preview.row.depositType}</p>
                {["Shared", "Included", "Not applicable"].map(rule => {
                  const items = types.filter(t => preview.row.arrangements[t] === rule);
                  if (items.length === types.length)
                    return <p key={rule}>{rule === "Included" ? tr("All included in rent") :
                      rule === "Shared" ? tr("All bills ·") + " " + tr("Shared") : tr("No shared bills")}</p>;
                  return items.length > 0 && <p key={rule}>{tr(rule)} · {items.map(item => tr(item)).join(", ")}</p>;
                })}
                {preview.data.requests.filter(r => r.agreement === preview.row.id).map(r =>
                  <p key={r.id}>{tr("Request")} · {r.title} · {tr(r.status)}</p>)}
                {!!preview.row.inventory.length && <>
                  <h3>{tr("Handover inventory")}</h3>
                  <ItemList items={preview.row.inventory} />
                </>}
                <details className="arrangements">
                  <summary>{tr("Rent schedule ·")} {tr("period", { count: lines.length })}</summary>
                  {lines.map((line, i) => <p key={i}>{line}</p>)}
                </details>
              </>
            )}
            {k === "End agreement" && !!items.length && <>
              <h3>{tr("Move-out checklist")}</h3>
              <ItemList items={preview.row.inventory} returns />
            </>}
            {k === "Bill" && (
              <p>
                <strong>
                  {preview.row.label || tr(preview.row.kind)} ·{" "}
                  {money(preview.row.amount)}
                </strong>
                <br />
                {names[preview.row.property]} · {tr("Due")} {date(preview.row.due)}
              </p>
            )}
            {k !== "Agreement" && lines.map((s, i) => (
              <p key={i}>{s}</p>
            ))}
          </div>
        )}
        {error && <p role="alert">{tr(error)}</p>}
        <footer>
          {preview && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setError("");
                setPreview(null);
              }}
            >
              {tr("Edit")}
            </button>
          )}
          <button disabled={busy || processing || unavailable || !!noTargets || (k === "Settle deposit" && refund < 0)} className="primary">
            {busy
              ? tr("Saving…")
              : preview || both
                ? tr("Confirm")
                : k === "Void transaction"
                  ? tr("Void transaction")
                  : [
                        "Bill",
                        "Cancel bill",
                        "Cancel agreement",
                        "Settle deposit",
                        "Agreement",
                        "Change rent",
                        "End agreement",
                      ].includes(k)
                    ? tr("Review")
                    : k === "Tenant" && !x.id && !action.guide ? tr("Save tenant") : tr("Save")}
          </button>
          {k === "Tenant" && !x.id && !action.guide && !practiceHint &&
            <button value="assign" disabled={busy}>{tr("Save and assign room")}</button>}
          {k === "Room" && !x.id && !action.guide && !practiceHint && !defaults.assign &&
            <button value="another" disabled={busy}>{tr("Save and add another")}</button>}
        </footer>
      </form>
    </dialog>
  );
}
