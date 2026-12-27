import { useEffect, useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { calendarDate, locale, tr } from "./i18n.mjs";
import { choices, currencies, currencyLabel } from "./currency.mjs";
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

const normalize = text => text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d");

export function CurrencyPicker({ label, hint, name, value, onSelect, disabled, original, exclude }) {
  const id = useId();
  const [query, setQuery] = useState(null);
  const [active, setActive] = useState(0);
  const open = query !== null;
  const options = choices().filter(([code]) => code !== exclude);
  if (original) options.unshift(["", tr("Original currencies")]);
  const selected = options.find(([code]) => code === value)?.[1] || value;
  const term = normalize(query || "").trim();
  const matches = options.filter(([code, title]) => code.toLowerCase().includes(term) || normalize(title).includes(term));
  const highlight = matches[active]?.[0];
  function search(text) {
    setQuery(text);
    setActive(0);
  }
  function choose(code) {
    search(null);
    if (code !== value) onSelect(code);
  }
  useEffect(() => {
    if (open && highlight !== undefined)
      document.getElementById(id + "-" + highlight)?.scrollIntoView({ block: "nearest" });
  }, [id, open, highlight]);
  function keyDown(e) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) search("");
      else if (matches.length) setActive((active + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length);
    } else if (open && e.key === "Enter") {
      e.preventDefault();
      if (highlight !== undefined) choose(highlight);
    } else if (open && e.key === "Escape") {
      e.preventDefault();
      search(null);
    }
  }
  return <div className="currency-picker">
    <label htmlFor={id}>{label}</label>
    {name && <input type="hidden" name={name} value={value} />}
    <div className="currency-input">
      <input id={id} role="combobox" aria-expanded={open} aria-autocomplete="list"
        aria-describedby={hint ? id + "-hint" : undefined}
        aria-controls={open ? id + "-list" : undefined}
        aria-activedescendant={open && highlight !== undefined ? id + "-" + highlight : undefined}
        autoComplete="off" spellCheck={false} disabled={disabled} value={query ?? selected}
        placeholder={tr("Search currencies")} onFocus={() => search("")}
        onClick={() => !open && search("")} onBlur={() => search(null)}
        onChange={e => search(e.target.value)} onKeyDown={keyDown} />
      <ChevronDown size={16} aria-hidden="true" />
    </div>
    {open && <div className="currency-list" id={id + "-list"} role="listbox" aria-label={label}>
      {!matches.length && <div role="status">{tr("No matching currencies")}</div>}
      {matches.map(([code, title], i) => <div key={code} id={id + "-" + code}
        role="option" aria-selected={value === code} data-active={i === active}
        onMouseDown={e => e.preventDefault()} onClick={() => choose(code)}>{title}</div>)}
    </div>}
    {hint && <small id={id + "-hint"}>{hint}</small>}
  </div>;
}

export function CurrencySelector({ preferences, settings = false }) {
  return <>
    {settings && <CurrencyPicker label={tr("Currency for new properties")}
      hint={tr("Preselected when you add a property. Existing properties keep their currency.")}
      disabled={preferences.saving} value={preferences.defaultCurrency}
      onSelect={defaultCurrency => preferences.change({ defaultCurrency })} />}
    <CurrencyPicker label={settings ? tr("Dashboard currency") : tr("Display amounts in")}
      hint={settings && tr("Combine totals across properties without changing saved amounts.")}
      disabled={preferences.saving} value={preferences.reportingCurrency} original
      onSelect={reportingCurrency => preferences.change({ reportingCurrency })} />
    {preferences.failed && <small role="alert">{tr("Could not save currency preferences.")}</small>}
  </>;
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
      <summary>{tr("Estimated in {{currency}}", { currency: currencyLabel(target) })} · {tr("View exchange rates")}</summary>
      <p>{tr("Receipts use the payment date. Scheduled rent uses the due date. Balances and projections use the report cutoff.")}</p>
      <div className="fx-history">
        {observations.map((r, i) => <div key={i}>
          <span>{calendarDate(r.requested)}</span>
          <strong>1 {currencyLabel(r.from)} = {number.format(r.rate)} {currencyLabel(target)}</strong>
          <span>{tr(r.source)} · {calendarDate(r.date)}</span>
        </div>)}
      </div>
    </details>
    {fallback && <small>{tr("Some rates use a previous date. Check exchange rates for details.")}</small>}
    {conversion.temporary && <small>{tr("Rates are not saved. Historical estimates may change.")}</small>}
  </div>;
}
