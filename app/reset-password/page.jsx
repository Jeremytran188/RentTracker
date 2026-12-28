"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import { CircleCheck, Eye, EyeOff, Link2Off } from "lucide-react";
import { tr, serviceError } from "../i18n.mjs";
import { LanguageContext, LanguageSelector, useLanguage, validationMessage } from "../language";
import { Brand, ResetRequest } from "../password-recovery";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const storageKey = "renttracker-password-recovery";
const expiryKey = storageKey + "-expires";
const signIn = () => location.replace("/");

function clearRecovery() {
  sessionStorage.removeItem(storageKey);
  sessionStorage.removeItem(expiryKey);
}

// Never give the workspace client the recovery fragment. A separate tab-scoped
// session survives reloads without broadcasting a sign-in to workspace tabs.
async function openRecovery() {
  const params = new URLSearchParams(location.hash.slice(1));
  const callback = Boolean(location.hash || location.search);
  const valid = params.get("type") === "recovery" && params.has("access_token") &&
    !params.has("error") && !params.has("error_code");
  const deadline = Number(sessionStorage.getItem(expiryKey));
  if (callback || !(deadline > Date.now())) clearRecovery();
  const { auth } = createClient(url, key, { auth: {
    storageKey, storage: sessionStorage, autoRefreshToken: false,
    detectSessionInUrl: Boolean(valid),
  } });
  try {
    const { error } = await auth.initialize();
    if (error || (callback && !valid)) return { auth };
    const { data } = await auth.getSession();
    const expires = callback ? data.session?.expires_at * 1000 : deadline;
    if (!data.session || !(expires > Date.now())) {
      clearRecovery();
      return { auth };
    }
    sessionStorage.setItem(expiryKey, String(expires));
    return { auth, userId: data.session.user.id, expires };
  } finally {
    if (callback) history.replaceState(history.state, "", location.pathname);
  }
}

async function endRecovery(auth, userId) {
  const { error } = await auth.signOut({ scope: "global" });
  if (error) await auth.signOut({ scope: "local" });
  // Clear an existing workspace login for this account in other tabs too.
  const workspace = createClient(url, key, { auth: { detectSessionInUrl: false, autoRefreshToken: false } });
  const { data } = await workspace.auth.getSession();
  if (data.session?.user.id === userId) await workspace.auth.signOut({ scope: "local" });
  return error;
}

function PasswordField({ name, label }) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return (
    <div className="password-field">
      <label htmlFor={name}>{label}</label>
      <div>
        <input id={name} name={name} required minLength={8}
          type={visible ? "text" : "password"} autoComplete="new-password" />
        <button type="button" aria-controls={name}
          aria-label={visible ? tr("Hide password") : tr("Show password")}
          onClick={() => setVisible(!visible)}>
          <Icon size={19} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export default function ResetPassword() {
  const initialization = useRef(null);
  const [step, setStep] = useState("loading");
  const [client, setClient] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const language = useLanguage(null, null);

  useEffect(() => {
    if (!url || !key) return;
    let active = true;
    // React may mount twice in development. Consume the callback only once.
    initialization.current ??= openRecovery();
    initialization.current.then(result => {
      if (!active) return;
      setClient(result);
      setStep(result.userId ? "password" : "expired");
    }).catch(() => {
      if (active) setStep("failed");
    });
    function newLink() {
      if (location.hash) location.reload();
    }
    window.addEventListener("hashchange", newLink);
    return () => {
      active = false;
      window.removeEventListener("hashchange", newLink);
    };
  }, []);

  function expire() {
    clearRecovery();
    setStep("expired");
  }

  useEffect(() => {
    if (step !== "password" || busy) return;
    const timer = setTimeout(expire, Math.max(0, client.expires - Date.now()));
    return () => clearTimeout(timer);
  }, [client, step, busy]);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    if (Date.now() >= client.expires) return expire();
    const form = event.currentTarget;
    const { password, confirmation } = Object.fromEntries(new FormData(form));
    if (password !== confirmation) {
      setMessage("Passwords don’t match.");
      form.elements.confirmation.focus();
      return;
    }
    setBusy(true);
    setMessage("");
    const { auth, userId } = client;
    try {
      const { error } = await auth.updateUser({ password });
      if (error) throw error;
    } catch (error) {
      if ([401, 403].includes(error.status) || error.name === "AuthSessionMissingError" ||
          ["session_not_found", "session_expired", "bad_jwt", "refresh_token_not_found"].includes(error.code)) {
        expire();
      } else setMessage(serviceError(error));
      setBusy(false);
      return;
    }
    // A logout failure must not invite another password submission.
    try {
      const error = await endRecovery(auth, userId);
      if (error) throw error;
    } catch {
      setMessage("We couldn’t confirm sign-out on all devices.");
    } finally {
      clearRecovery();
      setClient(null);
      setBusy(false);
      setStep("success");
    }
  }

  if (!language.ready) return <main className="auth"><Brand /></main>;
  return (
    <main className="auth recovery">
      <Brand />
      <LanguageContext.Provider value={language}><LanguageSelector /></LanguageContext.Provider>
      {!url || !key ? tr("Configure Supabase to enable accounts.") :
        step === "loading" ? <p role="status">{tr("Loading…")}</p> :
        step === "failed" ? <>
          <p role="alert">{tr("Request failed. Please try again.")}</p>
          <button onClick={() => location.reload()}>{tr("Try again")}</button>
        </> :
        step === "request" ? <ResetRequest auth={client.auth} onSignIn={signIn} /> :
        step === "expired" ? <>
          <Link2Off aria-hidden="true" />
          <h1>{tr("This link is no longer valid")}</h1>
          <p role="alert">{tr("The link may have expired or already been used.")}</p>
          <button className="primary" onClick={() => setStep("request")}>{tr("Request another link")}</button>
          <button onClick={signIn}>{tr("Sign in")}</button>
        </> :
        step === "success" ? <>
          <CircleCheck aria-hidden="true" />
          <h1>{tr("Password updated")}</h1>
          <p role="status">{tr("Sign in with your new password.")}</p>
          {message && <p role="alert">{tr(message)}</p>}
          <button className="primary" onClick={signIn}>{tr("Sign in")}</button>
        </> :
        <form onInvalid={validationMessage} onSubmit={submit}>
          <h1>{tr("Create new password")}</h1>
          <p>{tr("Use at least 8 characters.")}</p>
          <PasswordField name="password" label={tr("New password")} />
          <PasswordField name="confirmation" label={tr("Confirm password")} />
          {message && <p role="alert">{tr(message)}</p>}
          <button className="primary" disabled={busy}>
            {busy ? tr("Please wait…") : tr("Update password")}
          </button>
        </form>}
    </main>
  );
}
