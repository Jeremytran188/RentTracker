import { useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { Camera, Check, Plus, Printer, Trash2, X } from "lucide-react";
import { calendarDate, tr } from "./i18n.mjs";
import { compressPhoto, conditions, copyItems, isPhoto, newItem, returnTotals } from "./handover.mjs";
import styles from "./handover.module.css";

export function Photos({ item, update, processing, setProcessing, print }) {
  const [error, setError] = useState("");
  const viewer = useRef(null);
  const file = useRef(null);
  const photos = (item.photos || []).filter(isPhoto);
  async function attach(event) {
    const image = event.target.files[0];
    if (!image) return;
    event.target.value = "";
    setError("");
    setProcessing(true);
    try {
      const photo = await compressPhoto(image);
      update({ photos: [...photos, photo] });
    } catch (err) {
      setError(err.name === "Error" ? err.message : "Photo could not be loaded.");
    } finally {
      setProcessing(false);
    }
  }
  if (!photos.length && !update) return null;
  return <div className={styles.photos}>
    {photos.map((src, i) => print ? <img key={i} src={src} alt={item.name} /> :
      <div key={i}>
        <button type="button" aria-label={tr("View photo")} onClick={() => {
          viewer.current.querySelector("img").src = src;
          viewer.current.showModal();
        }}><img src={src} alt={item.name} /></button>
        {update && <button type="button" disabled={processing} aria-label={tr("Remove photo")}
          onClick={() => update({ photos: photos.filter((_, n) => n !== i) })}><X size={16} /></button>}
      </div>)}
    {!print && photos.length > 0 && <dialog ref={viewer} closedby="any" aria-label={tr("View photo")}
      className={styles.viewer} onCancel={event => event.stopPropagation()}>
      <button type="button" onClick={() => viewer.current.close()}><X size={16} />{tr("Close")}</button>
      <img alt={item.name} />
    </dialog>}
    {update && photos.length < 3 && <>
      <input hidden ref={file} type="file" accept="image/jpeg,image/png,image/webp" onChange={attach} />
      <button type="button" disabled={processing} onClick={() => file.current.click()}>
        <Camera size={16} />{tr("Add photo")}
      </button>
    </>}
    {error && <span role="alert">{tr(error)}</span>}
  </div>;
}

function Description({ item, print }) {
  return <>
    <div><strong>{item.name} × {item.quantity}</strong> · {tr(item.condition || "Not specified")}</div>
    {item.notes && <div className={styles.notes}>{item.notes}</div>}
    <Photos item={item} print={print} />
  </>;
}

function results({ quantity, check }) {
  if (!check) return tr("Unchecked");
  const missing = quantity - check.returned;
  return [
    tr("Returned quantity") + " " + check.returned + "/" + quantity,
    missing > 0 && tr("Missing items") + " " + missing,
    Number(check.damaged) > 0 && tr("Damaged") + " " + check.damaged,
  ].filter(Boolean).join(" · ");
}

function Result({ item }) {
  const { check, quantity } = item;
  return <div className={styles.result} data-issue={!!check && (check.returned < quantity || check.damaged > 0)}>
    {results(item)}
    {check?.notes && <div className={styles.notes}>{check.notes}</div>}
  </div>;
}

export function ItemList({ items, returns = false, print = false }) {
  if (!items?.length) return null;
  return <ol className={styles.list}>
    {items.map(item => <li key={item.id}>
      <Description item={item} print={print} />
      {returns && <Result item={item} />}
    </li>)}
  </ol>;
}

function Quantity({ label, min, max, value, change }) {
  return <label>{tr(label)}
    <input type="number" inputMode="numeric" data-quantity="" min={min} max={max} required value={value}
      onChange={e => change(e.target.value)} />
  </label>;
}

export function ItemEditor({ items, setItems, template, source, previous, roomMode = false,
  processing, setProcessing }) {
  const [expanded, setExpanded] = useState(null);
  const editor = useRef(null);
  const nameInput = useRef(null);
  function edit(item, add = false) {
    const invalid = editor.current.querySelector("input:invalid");
    if (invalid) return invalid.reportValidity();
    flushSync(() => {
      if (add) setItems(current => [...current, item]);
      setExpanded(item?.id);
    });
    nameInput.current?.focus();
  }
  if (!items.length && previous?.length) {
    return <div className={styles.suggestion}>
      <strong>{tr("This room previously had items", { count: previous.length })}</strong>
      <div className={styles.tools}>
        <button type="button" className="primary" onClick={() => setItems(copyItems(previous))}>
          {tr("Use previous inventory")}</button>
        <button type="button" onClick={() => setItems([])}>{tr("Start empty")}</button>
      </div>
    </div>;
  }
  return <div className={styles.editor} ref={editor}>
    <div className="hint">{tr(roomMode ? "Reuse these items when renting out this room."
      : source === "template" ? "Pre-filled from the room template."
      : source === "renewal" ? "Pre-filled from the agreement being renewed."
      : "List the items provided to the tenant.")}</div>
    {items.map((item, i) => {
      const update = patch => setItems(current => current.map(row =>
        row.id === item.id ? { ...row, ...patch } : row));
      const editing = expanded === item.id;
      return <div key={item.id} className={styles.item}>
        <div className={styles.bar}>
          <strong>{editing || !item.name ? tr("Item") + " " + (i + 1) : item.name + " × " + item.quantity}</strong>
          <button type="button" disabled={processing} onClick={() => edit(editing ? null : item)}>
            {editing ? tr("Done") : tr("Edit")}</button>
          <button type="button" aria-label={tr("Remove item")} disabled={processing}
            onClick={() => setItems(items.filter(row => row.id !== item.id))}><Trash2 size={16} /></button>
        </div>
        {!editing && <div className={styles.notes}>{tr(item.condition || "Not specified")}{item.notes && " · " + item.notes}</div>}
        {editing && <div>
          <label>{tr("Item name")}
            <input ref={nameInput} required pattern=".*\S.*" value={item.name} onChange={e => update({ name: e.target.value })} />
          </label>
          <div className={styles.columns}>
            <Quantity label="Quantity" min={1} value={item.quantity} change={quantity => update({ quantity })} />
            <label>{tr("Condition")}
              <select value={item.condition} onChange={e => update({ condition: e.target.value })}>
                <option value="">{tr("Not specified")}</option>
                {conditions.map(c => <option key={c} value={c}>{tr(c)}</option>)}
              </select>
            </label>
          </div>
          <label>{tr("Notes (optional)")}
            <input value={item.notes} onChange={e => update({ notes: e.target.value })} />
          </label>
          {!roomMode && <Photos {...{ item, update, processing, setProcessing }} />}
        </div>}
      </div>;
    })}
    <button type="button" disabled={processing} onClick={() => edit(newItem(), true)}><Plus size={16} />{tr("Add item")}</button>
    {!roomMode && (!!template?.length || items.length > 0) && <div className={styles.resets}>
      {!!template?.length && <button type="button" disabled={processing || source === "template"}
        onClick={() => setItems(copyItems(template), "template")}>{tr("Reset to template")}</button>}
      {items.length > 0 && <button type="button" className={styles.clear} disabled={processing}
        onClick={() => setItems([])}>{tr("Clear all")}</button>}
    </div>}
    {processing && <div role="status">{tr("Processing photo…")}</div>}
  </div>;
}

export function ReturnEditor({ items, setItems }) {
  if (!items.length) return null;
  return <>
    <h3>{tr("Move-out checklist")}</h3>
    <div className="hint">{tr("Check each item you inspected. Count damaged items among the returns.")}</div>
    {items.map(item => {
      const { check, quantity } = item;
      const update = next => setItems(items.map(row => row === item ? { ...row, check: next } : row));
      return <div key={item.id} className={styles.item}>
        <Description item={item} />
        <label className="check">
          <input type="checkbox" checked={!!check} onChange={e => update(e.target.checked
            ? { returned: quantity, damaged: 0, notes: "" } : undefined)} />
          {tr("Checked")}
        </label>
        {check && <>
          <div className={styles.columns}>
            <Quantity label="Returned quantity" min={0} max={quantity} value={check.returned}
              change={returned => update({ ...check, returned })} />
            <Quantity label="Damaged quantity" min={0} max={check.returned} value={check.damaged}
              change={damaged => update({ ...check, damaged })} />
          </div>
          <label>{tr("Return notes")}
            <input value={check.notes} onChange={e => update({ ...check, notes: e.target.value })} />
          </label>
          <Result item={item} />
        </>}
      </div>;
    })}
  </>;
}

export function SettlementInventory({ items, useReason }) {
  if (!items?.length) return null;
  const { unchecked, missing, damaged } = returnTotals(items);
  const issues = items.filter(item => item.check && (item.check.damaged || item.check.returned < item.quantity));
  return <div className={styles.item}>
    <strong>{tr("Move-out checklist")}</strong>
    <div>{tr("Missing items")} {missing} · {tr("Damaged")} {damaged} · {tr("Unchecked")} {unchecked}</div>
    {issues.map(item => <div key={item.id}>{item.name} · {results(item)}
      {item.check.notes && " · " + item.check.notes}</div>)}
    {!!issues.length && <>
      <div className="hint">{tr("Enter any deduction manually. No amount is deducted automatically.")}</div>
      {useReason && <button type="button" onClick={() =>
        useReason(issues.map(item => item.name + " — " + results(item)).join(", "))}>
        {tr("Use inventory details as reason")}</button>}
    </>}
  </div>;
}

export function HandoverActions({ agreement, names, open, ended, held }) {
  const [printing, setPrinting] = useState(false);
  const items = agreement.inventory;
  const hasChecks = items.some(item => item.check);
  function print() {
    flushSync(() => setPrinting(true));
    window.addEventListener("afterprint", () => setPrinting(false), { once: true });
    window.print();
  }
  return <>
    <ItemList items={items} returns={ended || hasChecks} />
    <div className={styles.tools}>
      <button onClick={print}><Printer size={16} />{tr("Print handover")}</button>
      {!!agreement.end && <button onClick={() => open("Check returns", agreement)}>
        <Check size={16} />{tr("Check returns")}</button>}
      {ended && held > 0 && <button onClick={() => open("Settle deposit", agreement)}>{tr("Settle deposit")}</button>}
    </div>
    {printing && createPortal(<div className="handover-print">
      <h1>{tr("Handover inventory")}</h1>
      <p>{tr("Tenant")} · {names[agreement.tenant]}</p>
      <p>{tr("Room")} · {names[agreement.room]}</p>
      <p>{calendarDate(agreement.start)} – {calendarDate(agreement.end) || tr("Ongoing")}</p>
      <ItemList items={items} returns={ended || hasChecks} print />
      <div className={styles.signatures}>
        <div>{tr("Landlord signature and date")}</div>
        <div>{tr("Tenant signature and date")}</div>
      </div>
    </div>, document.body)}
  </>;
}
