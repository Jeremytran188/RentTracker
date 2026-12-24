import { useState, useRef, useEffect } from "react";
import { X } from "lucide-react";
import {
  types,
  frequencies,
  cents,
  split,
  overlaps,
  ledger,
  money,
  add,
  schedule,
} from "./ledger.mjs";

export default function Editor({
  action,
  close,
  db,
  save,
  today,
  names,
  accounts,
  horizon,
}) {
  const { kind: k, item: x = {}, defaults = {} } = action;
  const [v, setValues] = useState({ ...defaults, ...x }),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [preview, setPreview] = useState(null);
  const ref = useRef();
  useEffect(() => {
    ref.current.showModal();
  }, []);
  function field(
    name,
    label,
    type = "text",
    value = v[name],
    optional = false,
  ) {
    const props = { name, defaultValue: value ?? "", required: !optional };
    return (
      <label key={name}>
        {label}
        {Array.isArray(type) ? (
          <select {...props}>
            <option value="">Select…</option>
            {type.map((t) => {
              const [id, text] = typeof t === "string" ? [t, t] : t;
              return (
                <option key={id} value={id}>
                  {text}
                </option>
              );
            })}
          </select>
        ) : (
          <input
            {...props}
            type={type}
            {...(type === "number"
              ? { step: ".01", min: optional ? "0" : "0.01", max: 999999999 }
              : {})}
            {...(name === "date" ? { max: today } : {})}
          />
        )}
      </label>
    );
  }
  const choices = (xs) => xs.map((r) => [r.id, names[r.id]]);
  const property = field(
    "property",
    "Property",
    choices(db.properties.filter((p) => !p.archived)),
  );
  const dates = (
    <>
      {field("start", "Period starts", "date")}
      {field("end", "Period ends", "date")}
    </>
  );
  const amount = field("amount", "Amount ($)", "number");
  const due = field("due", "Due date", "date");
  const note = field("note", "Note", "text", "", true);
  const terms = (
    <>
      {amount}
      {field("frequency", "Rent frequency", frequencies, "Monthly")}
      {field("due", "First due date", "date")}
    </>
  );
  const agreement = field(
    "agreement",
    "Tenant and room",
    choices(db.agreements),
  );
  const transaction = (
    <>
      {amount}
      {field("date", "Transaction date", "date", today)}
      {field(
        "method",
        "Method",
        ["Bank transfer", "Cash", "Card", "Check", "Other"],
        "Bank transfer",
      )}
    </>
  );
  const targets = accounts.charges
    .filter(
      (c) =>
        c.agreement === v.agreement &&
        c.left &&
        (k === "Deposit" || c.type === (v.kind || "Rent")),
    )
    .map((c) => [
      c.id,
      (c.label || c.type) + " · " + c.start + " · " + money(c.left),
    ]);
  const eligible = db.agreements.filter(
    (a) =>
      db.rooms.some((r) => r.id === a.room && r.property === v.property) &&
      a.arrangements[v.kind] === "Shared" &&
      (!v.start || !v.end || overlaps(a, v)),
  );
  const override = field(
    "override",
    "Final rent override ($, optional)",
    "number",
    x.override == null ? "" : x.override / 100,
    true,
  );
  const forms = {
    Property: (
      <>
        {field("name", "Property name")}
        {field("address", "Address")}
      </>
    ),
    Room: (
      <>
        {x.id ? null : property}
        {field("name", "Room name")}
      </>
    ),
    Tenant: (
      <>
        {field("name", "Full name")}
        {field("email", "Email", "email", v.email, true)}
        {field("phone", "Phone", "tel", v.phone, true)}
      </>
    ),
    Agreement: (
      <>
        {property}
        <div key={v.property}>
          {field(
            "room",
            "Room",
            choices(
              db.rooms.filter((r) => r.property === v.property && !r.archived),
            ),
          )}
        </div>
        {field("tenant", "Tenant", choices(db.tenants))}
        {field("start", "Move-in / first period starts", "date", today)}
        {field("end", "Move-out (optional)", "date", "", true)}
        {terms}
        {field(
          "timing",
          "Rent timing",
          ["In advance", "In arrears"],
          "In advance",
        )}
        {field("depositType", "Deposit type", "text", "Security")}
        {field("deposit", "Deposit required ($)", "number", 0, true)}
        <h3>Bill arrangements</h3>
        {types.map((t) =>
          field(t, t, ["Shared", "Included", "Not applicable"], "Shared"),
        )}
      </>
    ),
    "Change rent": (
      <>
        {field("start", "Effective date", "date", today)}
        {terms}
      </>
    ),
    "End agreement": (
      <>
        {field("end", "Last occupied day", "date", x.end || today)}
        {override}
      </>
    ),
    Bill: (
      <>
        {property}
        {field("kind", "Bill type", types)}
        {v.kind === "Custom" && field("label", "Custom bill name")}
        {amount}
        {dates}
        {due}
        {field("split", "Allocation", ["Equal", "Manual"], "Equal")}
        <h3>Participating tenants</h3>
        {!eligible.length && (
          <p>
            Select a property and bill type. Only overlapping agreements sharing
            this bill appear.
          </p>
        )}
        {eligible.map((a) => (
          <div key={a.id}>
            <label className="check">
              <input type="checkbox" name={"share" + a.id} />
              {names[a.id]} · {a.start} to {a.end || "ongoing"}
            </label>
            {v.split === "Manual" &&
              v["share" + a.id] &&
              field("part" + a.id, "Share ($)", "number")}
          </div>
        ))}
      </>
    ),
    Payment: (
      <>
        {agreement}
        {field("kind", "Payment type", ["Rent", "Bill"], "Rent")}
        <div key={v.agreement + v.kind}>
          {field(
            "target",
            "Allocate to",
            (v.kind === "Bill"
              ? []
              : [["auto", "Oldest rent first, then future rent"]]
            ).concat(targets),
            "auto",
          )}
        </div>
        {transaction}
        {note}
      </>
    ),
    Deposit: (
      <>
        {agreement}
        {field(
          "kind",
          "Transaction",
          ["Received", "Returned", "Deducted", "Applied"],
          "Received",
        )}
        {v.kind === "Applied" && (
          <div key={v.agreement}>
            {field("target", "Outstanding charge", targets)}
          </div>
        )}
        {transaction}
        {field("heldAt", "Held or lodged at", "text", "", true)}
        {field("reference", "Reference", "text", "", true)}
        {v.kind === "Deducted" ? field("note", "Reason") : note}
      </>
    ),
    "Void transaction": (
      <>
        <p>
          Void {money(x.amount)} from {x.date}? The original entry stays in
          history.
        </p>
        {field("reason", "Correction reason")}
      </>
    ),
  };
  async function submit(e) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    setError("");
    try {
      if (preview) {
        setBusy(true);
        await save(preview.data);
        close();
        return;
      }
      let table = {
        Property: "properties",
        Room: "rooms",
        Tenant: "tenants",
        Agreement: "agreements",
        Bill: "bills",
        Payment: "entries",
        Deposit: "entries",
        "Change rent": "agreements",
        "End agreement": "agreements",
        "Void transaction": "entries",
      }[k];
      const id = x.id || crypto.randomUUID();
      let row = { ...x, ...f, id },
        summary = [];
      if (f.amount) row.amount = cents(f.amount);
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
            room: f.room,
            tenant: f.tenant,
            start: f.start,
            end: f.end,
            advance: f.timing === "In advance",
            depositType: f.depositType,
            deposit: cents(f.deposit || "0"),
            arrangements: Object.fromEntries(types.map((t) => [t, f[t]])),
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
      if (k === "End agreement") {
        if (f.end < x.terms.at(-1).start)
          throw Error("End cannot precede the latest term.");
        row.override = f.override === "" ? null : cents(f.override);
      }
      if (table === "agreements") {
        if (
          db.agreements.some(
            (a) => a.id !== id && a.room === row.room && overlaps(a, row),
          )
        )
          throw Error("This room already has an agreement for those dates.");
        summary = schedule(
          row,
          [horizon, row.end || "", add(f.start || row.start, 365)]
            .sort()
            .at(-1),
        )
          .filter((c) => k !== "Change rent" || c.end >= add(f.start, -1))
          .map(
            (c) =>
              c.start +
              " – " +
              c.end +
              " · Due " +
              c.due +
              " · " +
              money(c.amount) +
              " " +
              c.calculation,
          );
      }
      if (k === "Change rent" || k === "End agreement") {
        const last = x.terms.at(-1);
        summary.unshift(
          "Previous terms ? " +
            money(last.amount) +
            " " +
            last.frequency +
            " ? Ends " +
            (x.end || "when ended"),
        );
      }
      if (k === "Bill") {
        const shares = split(
          row.amount,
          eligible
            .filter((a) => f["share" + a.id])
            .map((a) => ({
              agreement: a.id,
              amount:
                f.split === "Manual" ? cents(f["part" + a.id]) : undefined,
            })),
        );
        row = {
          id,
          property: f.property,
          start: f.start,
          end: f.end,
          due: f.due,
          kind: f.kind,
          label: f.label || "",
          amount: row.amount,
          shares,
        };
        summary = shares.map(
          (s) => names[s.agreement] + " · " + money(s.amount),
        );
      }
      if (k === "Void transaction")
        row = { ...x, voided: f.reason.trim(), voidDate: today };
      if (k === "Payment" || k === "Deposit") {
        row.created = Date.now();
        if (row.target === "auto") row.target = "";
        if (
          row.target &&
          row.amount > accounts.charges.find((c) => c.id === f.target).left
        )
          throw Error(
            "Amount exceeds balance. For advance rent choose oldest rent first.",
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
      ledger(data, horizon);
      if (summary.length) {
        setPreview({ data, summary });
        return;
      }
      setBusy(true);
      await save(data);
      close();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog ref={ref} onCancel={close}>
      <header>
        <h2>{preview ? "Review changes" : k}</h2>
        <button aria-label="Close" onClick={close}>
          <X />
        </button>
      </header>
      <form
        onSubmit={submit}
        onChange={(e) =>
          setValues({
            ...v,
            ...Object.fromEntries(new FormData(e.currentTarget)),
            [e.target.name]:
              e.target.type === "checkbox" ? e.target.checked : e.target.value,
          })
        }
      >
        <section hidden={!!preview}>{forms[k]}</section>
        {preview && (
          <div className="preview">
            {preview.summary.map((s, i) => (
              <p key={i}>{s}</p>
            ))}
          </div>
        )}
        <p role="alert">{error}</p>
        <footer>
          {preview && (
            <button type="button" onClick={() => setPreview(null)}>
              Edit
            </button>
          )}
          <button disabled={busy} className="primary">
            {preview
              ? "Confirm"
              : ["Bill", "Agreement", "Change rent", "End agreement"].includes(
                    k,
                  )
                ? "Review"
                : "Save"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
