"use client";

import { useEffect, useRef, useState } from "react";
import { activate, loadLanguage, locale, preference, tr } from "../i18n.mjs";
import { categories } from "../work.mjs";
import s from "../work.module.css";

async function send(submission) {
  const [owner, token] = location.hash.slice(1).split("/");
  const response = await fetch("/api/tenant-requests", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ owner, token, submission }), cache: "no-store", referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw Error(response.status === 429 ? "Daily limit reached. Contact your landlord." :
    response.status === 404 || response.status === 400 ? "This link is invalid or expired." : "Request failed. Please try again.");
  return response.json();
}

export default function Portal() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const key = useRef(null);
  useEffect(() => {
    const reload = () => location.reload();
    window.addEventListener("hashchange", reload);
    const code = preference("", "", navigator.languages);
    loadLanguage(code).then(() => { activate(code); return send(); })
      .then(setRows).catch(err => setError(err.message));
    return () => window.removeEventListener("hashchange", reload);
  }, []);
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget;
    setBusy(true);
    setError("");
    try {
      key.current ||= crypto.randomUUID();
      setRows(await send({ ...Object.fromEntries(new FormData(form)), key: key.current }));
      key.current = null;
      form.reset();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <main className={s.portal}>
    <h1>RentTracker · {tr("Requests")}</h1>
    {error && <p role="alert">{tr(error)}</p>}
    {!rows ? !error && <p>…</p> : <>
      <form onSubmit={submit}>
        <label>{tr("Title")}<input name="title" required maxLength={120} pattern=".*[^ ].*"/></label>
        <label>{tr("Category")}<select name="category" defaultValue="Repair">
          {categories.map(c => <option value={c} key={c}>{tr(c)}</option>)}
        </select></label>
        <label>{tr("Description")}<textarea name="description" maxLength={2000}/></label>
        <button className="primary" disabled={busy}>{tr("Submit request")}</button>
      </form>
      <div className={s.line}><h2>{tr("Requests")}</h2><button disabled={busy} onClick={() => location.reload()}>{tr("Refresh")}</button></div>
      <section aria-live="polite">
        {rows.map((row, i) => <div key={i} className={s.expense}>
          <div className={s.line}><strong>{row.title}</strong><span className={s.badge}>{tr(row.status)}</span></div>
          <small>{new Date(row.created).toLocaleString(locale())}</small>
        </div>)}
      </section>
    </>}
  </main>;
}
