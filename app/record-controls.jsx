import { useEffect, useRef, useState } from "react";
import { Archive, ChevronRight, History, RotateCcw, Trash2 } from "lucide-react";
import { locale, roomName, tr } from "./i18n.mjs";
import { retention, unexpired } from "./record-lifecycle.mjs";

const labels = { properties: "Property", tenants: "Tenant", rooms: "Room", agreements: "Agreement", bills: "Bill", entries: "Transaction", expenses: "Expense" };
const timestamp = ms => new Date(ms).toLocaleString(locale(), { dateStyle: "medium", timeStyle: "short" });

export function ArchiveTabs({ active, archived, filters, setFilters }) {
  const viewing = filters.status === "Archived";
  return <div className="archive-tabs">
    <button aria-pressed={!viewing} onClick={() => setFilters({})}>{tr("Active")} ({active})</button>
    <button aria-pressed={viewing} onClick={() => setFilters({ status: "Archived" })}>
      <Archive size={16} />{tr("Archived")} ({archived})
    </button>
  </div>;
}

export function RecordDialog({ request, close, commit }) {
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { removing, table, name, roomCount, warnings, detail } = request;
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const label = removing ? "Move to recycle bin" :
    { properties: "Archive property", rooms: "Archive room", tenants: "Archive tenant" }[table];
  return <dialog ref={ref} className="record-dialog" aria-labelledby="record-title"
    onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
    <h2 id="record-title">{tr(removing ? "Delete {{name}}?" : "Archive {{name}}?", { name })}</h2>
    {detail && <p className="hint">{detail}</p>}
    {table === "properties" && <p>{tr("Rooms affected")} · {roomCount}</p>}
    <p>{removing ? tr("You can restore this from Settings for 30 days. After that it will be permanently deleted.")
      : tr("Rental and payment history will be preserved. You can restore it later.")}</p>
    {!removing && table === "properties" && <p>{tr("Its rooms will also be hidden.")}</p>}
    {!!warnings.length && <div className="record-warning">
      <strong>{tr("These balances will remain open.")}</strong>
      {warnings.map(line => <p key={line}>{line}</p>)}
    </div>}
    {error && <p role="alert">{tr(error)}</p>}
    <footer>
      <button disabled={busy} onClick={close}>{tr("Cancel")}</button>
      <button disabled={busy} className={removing ? "record-delete" : "primary"} onClick={async () => {
        setBusy(true);
        try { await commit(); close(); }
        catch (err) { setError(err.message); setBusy(false); }
      }}>{busy ? tr("Saving…") : tr(label)}</button>
    </footer>
  </dialog>;
}

export function RecordHistory({ db, names, restore, actor }) {
  const [now, setNow] = useState(Date.now);
  const [limit, setLimit] = useState(10);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const trash = unexpired(db, now).reverse();
  // Expenses keep their own history. Show it alongside the rental records.
  const all = [...(db.activity || []), ...(db.expenses || []).flatMap(e =>
    (e.history || []).map(event => ({ ...event, table: "expenses", id: e.id })))].sort((a, b) => a.at - b.at);
  const events = all.slice(-limit).reverse();
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const deleted = new Map(trash.map(i => [i.record.id, i.record.name]));
  return <>
    {restore && <article className="record-history">
      <details>
        <summary><h2><Trash2 size={18} />{tr("Recycle bin")} ({trash.length})</h2><ChevronRight size={18} /></summary>
        <p className="hint">{tr("Deleted records are recoverable for 30 days.")}</p>
        {error && <p role="alert">{tr(error)}</p>}
        {trash.map(({ record, table, rooms, deletedAt }) => <div className="record-row" key={record.id}>
          <div>
            <strong>{tr(labels[table])} · {table === "rooms" ? roomName(record) : record.name}</strong>
            {table === "properties" && <small>{record.address} · {tr("Rooms")} ({rooms.length})</small>}
            {table === "rooms" && <small>{names[record.property] || deleted.get(record.property)}</small>}
            <small>{tr("Restore before")} · {timestamp(deletedAt + retention)}</small>
          </div>
          <button disabled={busy} onClick={async () => {
            setBusy(true);
            setError("");
            try { await restore(record.id); }
            catch (err) { setError(err.message); }
            finally { setBusy(false); }
          }}><RotateCcw size={16} />{tr("Restore")}</button>
        </div>)}
      </details>
    </article>}
    <article className="record-history">
      <details>
        <summary><h2><History size={18} />{tr("Activity history")}</h2><ChevronRight size={18} /></summary>
        {!events.length && <p className="hint">{tr("No record changes yet.")}</p>}
        {events.map(({ table, id, action, actor: by, at }, i) => {
          const row = db[table]?.find(x => x.id === id);
          const name = names[id] || deleted.get(id) || (table === "expenses" ? row?.title : names[row?.agreement]) || row?.label || tr(row?.kind) || "#" + id.slice(0, 8);
          return <div className="record-row" key={at + "-" + i}>
            <div><strong>{tr(action)} · {tr(labels[table])} · {name}</strong>
              <small>{timestamp(at)} · {by === actor ? tr("You") : by}</small>
            </div>
          </div>;
        })}
        {all.length > limit && <button onClick={() => setLimit(limit + 20)}>{tr("Show more")}</button>}
      </details>
    </article>
  </>;
}
