import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Globe } from "lucide-react";
import { activate, languages, loadLanguage, preference, tr } from "./i18n.mjs";

export const LanguageContext = createContext(null);

function stored(key, value) {
  try {
    if (value) localStorage.setItem(key, value);
    return localStorage.getItem(key);
  } catch { return null; }
}

// Signing in with Google or Microsoft leaves the page. Keep the language for a new account until the return.
const carried = "renttracker-sign-in-language";
export function carryLanguage(code) {
  try { sessionStorage.setItem(carried, code); } catch { /* The browser language applies instead. */ }
}
function takeLanguage() {
  try {
    const code = sessionStorage.getItem(carried);
    sessionStorage.removeItem(carried);
    return code;
  } catch { return null; }
}

export function useLanguage(user, cloud) {
  const id = user?.id ?? "guest";
  const key = "renttracker-language:" + id;
  const saved = user?.user_metadata?.language;
  const resolved = user !== undefined;
  const [state, setState] = useState({});
  const sequence = useRef(0);
  const explicit = useRef(null);

  useEffect(() => {
    if (!resolved) return;
    const request = ++sequence.current;
    const local = stored(key);
    const returned = takeLanguage();
    if (user && returned) explicit.current = returned;
    // A choice made on this sign-in screen applies only to this login.
    const initial = user && !saved && !local && explicit.current;
    const code = preference(saved, local || initial, navigator.languages);
    async function start() {
      let next = code;
      try { await loadLanguage(next); } catch { next = "en"; }
      if (request !== sequence.current) return;
      activate(next);
      if (!user) document.title = "RentTracker | " + tr("Rental management");
      if (saved === next) stored(key, next);
      if (user) explicit.current = null;
      if (initial && next === initial) {
        select(next);
      } else {
        setState({ id, code: next, failed: next !== code });
      }
    }
    start();
    return () => { sequence.current++; };
  }, [id, saved, resolved, key]);

  async function select(code) {
    const request = ++sequence.current;
    setState(old => ({ ...old, busy: true, failed: false }));
    try {
      await loadLanguage(code);
      if (request !== sequence.current) return;
      activate(code);
      stored(key, code);
      if (!user) {
        explicit.current = code;
        document.title = "RentTracker | " + tr("Rental management");
      }
      setState({ id, code, busy: !!(user && cloud) });
      if (user && cloud) {
        const { error } = await cloud.auth.updateUser({ data: { language: code, languagePending: false } });
        if (error) throw error;
      }
      if (request === sequence.current) setState({ id, code });
    } catch {
      if (request === sequence.current) setState(old => ({ ...old, busy: false, failed: true }));
    }
  }
  return { ...state, ready: resolved && state.id === id, select };
}

// Keep browser constraint enforcement and localize its feedback at submission.
export function validationMessage(event) {
  const input = event.target;
  const issue = input.validity;
  if (issue.customError) return;
  const key = issue.valueMissing ? "This field is required."
    : issue.typeMismatch && input.type === "email" ? "Enter a valid email address."
    : issue.tooShort ? "Use at least 8 characters."
    : issue.rangeOverflow ? "Maximum allowed: {{limit}}"
    : issue.rangeUnderflow ? "Minimum allowed: {{limit}}"
    : input.hasAttribute("data-quantity") ? "Check item quantities. Use whole numbers within the available quantity."
    : input.type === "number" ? "Check the decimal places for this currency."
    : "Check this value.";
  input.setCustomValidity(tr(key, { limit: issue.rangeOverflow ? input.max : input.min }));
  // Clear the temporary error after the browser has displayed the message.
  setTimeout(() => input.setCustomValidity(""), 0);
}

export function LanguageSelector() {
  const { code, busy, failed, select } = useContext(LanguageContext);
  return <div className="language">
    <label>
      <Globe size={18} aria-hidden="true" />
      <select aria-label={tr("Language")} value={code} disabled={busy}
        onChange={event => select(event.target.value)}>
        {Object.entries(languages).map(([value, language]) =>
          <option key={value} value={value} lang={value}>{language.name}</option>)}
      </select>
    </label>
    {failed && <small role="alert">{tr("Could not load or sync language.")}</small>}
  </div>;
}
