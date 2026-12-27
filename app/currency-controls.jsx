import { useEffect, useState } from "react";
import { calendarDate, locale, tr } from "./i18n.mjs";
import { choices, currencies } from "./currency.mjs";
import { convertReport, rateQueries } from "./exchange.mjs";

export function useCurrencyPreferences(user, cloud, demo) {
  const key = "renttracker-currency:" + user.id;
  const transient = !!demo;
  const [prefs, setPrefs] = useState(() => {
    let saved = user.user_metadata?.currencyPreferences;
    if (!saved && !transient) {
      try { saved = JSON.parse(localStorage.getItem(key)); } catch { /* private browser */ }
    }
    return {
      defaultCurrency: currencies.includes(saved?.defaultCurrency) ? saved.defaultCurrency : "USD",
      reportingCurrency: currencies.includes(saved?.reportingCurrency) ? saved.reportingCurrency : "",
    };
  });
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  async function change(patch) {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    setSaving(true);
    setFailed(false);
    try {
      if (cloud && !transient) {
        const { error } = await cloud.auth.updateUser({ data: { currencyPreferences: next } });
        if (error) throw error;
      } else if (!transient) localStorage.setItem(key, JSON.stringify(next));
    } catch { setFailed(true); }
    finally { setSaving(false); }
  }
  return { ...prefs, saving, failed, change };
}

export function CurrencySelector({ preferences, property = false }) {
  const key = property ? "defaultCurrency" : "reportingCurrency";
  return <label>{property ? tr("Default property currency") : tr("Reporting currency")}
    <select disabled={preferences.saving} value={preferences[key]}
      onChange={e => preferences.change({ [key]: e.target.value })}>
      {!property && <option value="">{tr("Original currencies")}</option>}
      {choices().map(([code, name]) => <option value={code} key={code}>{name}</option>)}
    </select>
    {preferences.failed && <small role="alert">{tr("Could not save currency preferences.")}</small>}
  </label>;
}

export function useConversion(lines, target, cloud) {
  const queries = JSON.stringify(rateQueries(lines, target));
  const [result, setResult] = useState({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (queries === "[]") return;
    const controller = new AbortController();
    const { signal } = controller;
    async function read() {
      const rates = new Map();
      let persistent = true;
      try {
        const token = (await cloud?.auth.getSession())?.data?.session?.access_token;
        for (const query of JSON.parse(queries)) {
          if (signal.aborted) return;
          const response = await fetch("/api/rates?" + query, {
            signal, headers: token ? { Authorization: "Bearer " + token } : {},
            cache: attempt ? "reload" : "default",
          });
          if (!response.ok) continue;
          const batch = await response.json();
          persistent &&= batch.persistent;
          for (const row of batch.rows) rates.set(row.date + row.quote, row.rate);
        }
      } catch { /* Missing pairs are displayed with their requested dates. */ }
      if (!signal.aborted) setResult({ queries, rates, persistent, attempt });
    }
    read();
    const refresh = setInterval(() => setAttempt(n => n + 1), 3600000);
    return () => { controller.abort(); clearInterval(refresh); };
  }, [cloud, queries, attempt]);
  if (!target) return {};
  if (queries !== "[]" && (queries !== result.queries || attempt !== result.attempt)) return { loading: true };
  return { ...convertReport(lines, target, result.rates || new Map()),
    temporary: queries !== "[]" && !result.persistent, retry: () => setAttempt(n => n + 1) };
}

export function ConversionDetails({ conversion, target }) {
  if (conversion.loading) return <p role="status">{tr("Loading exchange rates…")}</p>;
  if (!conversion.missing) return null;
  if (!conversion.data) return <div className="fx-warning" role="alert">
    {tr("Conversion incomplete. Showing and exporting original amounts.")}
    <details><summary>{tr("Missing rates")} ({conversion.missing.length})</summary>
      {conversion.missing.map(line => <div key={line}>{line}</div>)}
    </details>
    <button onClick={conversion.retry}>{tr("Retry")}</button>
  </div>;
  const { observations } = conversion;
  if (!observations.length) return null;
  const fallback = observations.some(r => r.date !== r.requested);
  const number = new Intl.NumberFormat(locale(), { maximumSignificantDigits: 10 });
  return <div className="fx-info">
    <details>
      <summary>{tr("Estimated in {{currency}}", { currency: target })} · {tr("Exchange rates")}</summary>
      <p>{tr("Receipts use the payment date. Scheduled rent uses the due date. Balances and projections use the report cutoff.")}</p>
      <div className="fx-history">
        {observations.map((r, i) => <div key={i}>
          <span>{calendarDate(r.requested)}</span>
          <strong>1 {r.from} = {number.format(r.rate)} {target}</strong>
          <span>{tr(r.source)} · {calendarDate(r.date)}</span>
        </div>)}
      </div>
    </details>
    {fallback && <small>{tr("Some rates use a previous date. Check exchange rates for details.")}</small>}
    {conversion.temporary && <small>{tr("Rates are not saved. Historical estimates may change.")}</small>}
  </div>;
}
