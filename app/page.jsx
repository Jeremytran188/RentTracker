"use client";
import { languages, tr, serviceError, signInError } from "./i18n.mjs";
import { validationMessage, LanguageSelector, LanguageContext, useLanguage } from "./language";
import { useState, useEffect } from "react";
import { createClient } from "@supabase/supabase-js";
import { Brand, ResetRequest, recoveryRedirect } from "./password-recovery";
import NewPasswordFields, { PasswordField, validateNewPassword } from "./new-password-fields";
import ProviderSignIn from "./provider-sign-in";
import Workspace from "./workspace";
import SharedAccess from "./shared-access";
import Home from "./home";
import Evening from "./evening";
import { clearDevice, pushRequest } from "./notification-client.mjs";
import { empty, add, types } from "./ledger.mjs";
import { readPortfolio } from "./portfolio-read.mjs";
import { unexpired } from "./record-lifecycle.mjs";
import { detectSession, hideTokens } from "./session-url.mjs";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
  key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
// Older emails (or a Supabase site URL fallback) may still target "/".
// Keep their credentials out of the persistent workspace client from the start.
const recovering = typeof window !== "undefined" && recoveryRedirect();
const cloud = url && key && !recovering ? createClient(url, key, { auth: { detectSessionInUrl: detectSession } }) : null;
const local = !url && !key && process.env.NODE_ENV === "development";
// Signed-out visitors start on the home page. Email links, alerts and the installed app go straight to the form.
function entrance() {
  if (typeof window === "undefined") return "home";
  const params = new URLSearchParams(location.search);
  if (params.has("demo")) return "demo";
  return ["sign-in", "invitation", "reminder", "portfolio", "error"].some(name => params.has(name)) ||
    location.hash.includes("error=") || navigator.standalone ||
    matchMedia("(display-mode: standalone)").matches ? "sign-in" : "home";
}
// Supabase reports a cancelled or failed Google or Microsoft sign-in in the return address.
// If the provider hasn't verified the address, Supabase emails a confirmation link to a new account.
// It sends nothing when another account has the address, and only the description tells the two apart.
function refused() {
  if (typeof window === "undefined") return "";
  const parts = [location.search, location.hash].map(part => new URLSearchParams(part.slice(1)));
  if (!parts.some(part => part.has("error"))) return "";
  if (!parts.some(part => part.get("error_code") === "provider_email_needs_verification"))
    return "Sign-in didn’t finish. Please try again.";
  return parts.some(part => part.get("error_description")?.includes("email has been sent"))
    ? "Check your email for a link."
    : "This Google or Microsoft email isn’t verified. Sign in with your password, or select Reset password to set one.";
}
function sample(today) {
  const db = empty();
  for (const [i, name] of [
    "Maple House",
    "Lakeview Apartments",
    "Oak Terrace",
  ].entries()) {
    db.properties.push({
      id: "p" + i,
      name,
      address: ["24 Maple Street", "18 Lake Road", "5 Oak Lane"][i],
    });
  }
  for (const [i, name] of [
    "Maya Chen",
    "James Wilson",
    "Sofia Davis",
    "Noah Kim",
    "Amelia Park",
    "Leo Nguyen",
    "",
    "",
  ].entries()) {
    const room = "r" + i,
      tenant = "t" + i,
      property = "p" + (i % 3),
      id = "a" + i;
    db.rooms.push({
      id: room,
      name: "Room " + (101 + Math.floor(i / 3)),
      property,
    });
    if (!name) continue;
    db.tenants.push({ id: tenant, name });
    const start = add(today, [-6, -2, 0, 2, 4, 6][i]),
      amount = [52000, 65000, 48000, 55000, 60000, 72000][i];
    const first = add(start, -28);
    db.agreements.push({
      id,
      room,
      tenant,
      start: first,
      end: i === 4 ? add(today, 17) : "",
      deposit: amount * 2,
      depositType: "Security",
      advance: true,
      arrangements: Object.fromEntries(types.map((t) => [t, "Shared"])),
      terms: [{ start: first, due: first, amount, frequency: "Fortnightly" }],
    });
    db.entries.push({
      id: "e" + i,
      agreement: id,
      kind: "Rent",
      amount: amount * 2,
      date: add(today, -i - 1),
      method: "Bank transfer",
      created: i,
    });
  }
  db.properties.push({
    id: "p3",
    name: "Harbour View",
    address: "12 Harbour Street, Sydney NSW 2000",
    country: "AU",
    currency: "AUD",
  });
  db.rooms.push({ id: "r8", name: "Room 101", property: "p3" });
  db.tenants.push({ id: "t8", name: "Olivia Tran" });
  const start = add(today, -24);
  const firstDue = add(start, 14);
  const rent = 80000;
  db.agreements.push({
    id: "a8",
    room: "r8",
    tenant: "t8",
    start,
    end: "",
    deposit: rent * 2,
    depositType: "Security",
    advance: false,
    arrangements: Object.fromEntries(types.map((t) => [t, "Shared"])),
    terms: [{ start, due: firstDue, amount: rent, frequency: "Fortnightly" }],
  });
  db.entries.push({
    id: "e8",
    agreement: "a8",
    kind: "Rent",
    amount: rent,
    date: firstDue,
    method: "Bank transfer",
    created: 8,
  });
  db.bills.push({
    id: "b",
    property: "p0",
    kind: "Electricity",
    start: add(today, -30),
    end: add(today, -1),
    due: add(today, 3),
    amount: 18000,
    shares: [
      { agreement: "a0", amount: 9000 },
      { agreement: "a3", amount: 9000 },
    ],
  });
  return db;
}
export default function Page() {
  const [user, setUser] = useState(),
    [mode, setMode] = useState("Sign in"),
    [resetEmail, setResetEmail] = useState(""),
    [busy, setBusy] = useState(false),
    [msg, setMessage] = useState(refused),
    [attempt, setAttempt] = useState(0),
    [state, setState] = useState(),
    [shared, setShared] = useState(null),
    // A push about a shared portfolio links to it. Open that one without showing the person's own first.
    [linked, setLinked] = useState(() => cloud && typeof window !== "undefined"
      ? new URLSearchParams(location.search).get("portfolio") : null),
    [today, setToday] = useState(""),
    [view, setView] = useState(entrance),
    [arriving, setArriving] = useState(false);
  const language = useLanguage(user, cloud);
  const active = shared && shared.viewer === user?.id ? shared : null;
  const owner = active?.owner ?? user?.id;
  useEffect(() => {
    function redirectRecovery() {
      if (recoveryRedirect()) location.replace("/reset-password" + location.search + location.hash);
    }
    if (recovering) return redirectRecovery();
    // Next.js saved the address before Supabase read it. Its history listener is ready once these effects finish.
    queueMicrotask(hideTokens);
    if (refused()) {
      // Reloading shouldn't repeat the message.
      const url = new URL(location.href);
      for (const name of ["error", "error_code", "error_description"]) url.searchParams.delete(name);
      url.searchParams.set("sign-in", "");
      url.hash = "";
      history.replaceState(history.state, "", url);
    }
    window.addEventListener("hashchange", redirectRecovery);
    const enter = () => setView(entrance());
    window.addEventListener("popstate", enter);
    const tick = () => setToday(new Date().toLocaleDateString("sv-SE"));
    tick();
    const timer = setInterval(tick, 60000);
    if (!cloud) setUser(local ? { id: "demo" } : null);
    const sub = cloud?.auth.onAuthStateChange((event, s) => {
      if (!s) {
        if (event === "SIGNED_OUT") {
          setMode("Sign in");
          setView("sign-in");
          setArriving(false);
          void clearDevice();
        }
        setShared(null);
        setState(null);
      }
      setUser(s?.user || null);
    });
    return () => {
      window.removeEventListener("hashchange", redirectRecovery);
      window.removeEventListener("popstate", enter);
      clearInterval(timer);
      sub?.data.subscription.unsubscribe();
    };
  }, []);
  useEffect(() => {
    if (!user || !linked) return;
    let alive = true;
    setMessage("");
    cloud.rpc("shared_portfolios").then(({ data, error }) => {
      if (!alive) return;
      if (error) return setMessage(serviceError(error));
      const portfolio = data.find(p => p.accepted && p.owner === linked);
      const url = new URL(location.href);
      url.searchParams.delete("portfolio");
      // Access has ended, so what the alert was about isn't in the portfolio that opens instead.
      if (!portfolio) url.searchParams.delete("reminder");
      history.replaceState(history.state, "", url);
      if (portfolio) setShared({ ...portfolio, viewer: user.id });
      setLinked(null);
    });
    return () => { alive = false; };
  }, [user?.id, linked, attempt]);
  useEffect(() => {
    if (!user || !today || linked) return;
    setMessage("");
    const controller = new AbortController();
    async function read() {
      if (local) {
        const state = JSON.parse(localStorage.getItem("renttracker-v1")) || { data: empty(), revision: 0 };
        const trash = unexpired(state.data);
        if (trash.length < state.data.trash?.length) {
          state.data.trash = trash;
          localStorage.setItem("renttracker-v1", JSON.stringify(state));
        }
        return setState(state);
      }
      const { data, error, status } = await readPortfolio(cloud, owner, controller.signal);
      if (!controller.signal.aborted) {
        if (error) setMessage(status === 0 || status >= 500
          ? "Couldn’t load your portfolio. Check your connection and try again."
          : serviceError(error));
        else if (!data && active) setMessage("This shared portfolio is no longer available.");
        else setState({ data: data?.data ?? empty(), revision: data?.revision ?? 0, owner, viewer: user.id });
      }
    }
    read();
    return () => controller.abort();
  }, [user?.id, owner, !!today, attempt, linked]);
  useEffect(() => {
    if (!user) return;
    const url = new URL(location.href);
    if (!url.searchParams.has("sign-in") && !url.searchParams.has("demo")) return;
    url.searchParams.delete("sign-in");
    url.searchParams.delete("demo");
    history.replaceState(history.state, "", url);
  }, [user?.id]);
  useEffect(() => {
    if (state) setArriving(false);
  }, [state]);
  useEffect(() => {
    if (user === null && view !== "demo") document.title = "RentTracker | " + tr("Rental management");
  }, [user, view]);
  function visit(next) {
    history.pushState(null, "", next === "home" ? "/" : "/?" + next);
    setView(next);
    setMode("Sign in");
    setMessage("");
    window.scrollTo(0, 0);
  }
  function switchPortfolio(portfolio) {
    setState(null);
    setMessage("");
    setShared(portfolio ? { ...portfolio, viewer: user.id } : null);
  }
  async function save(data) {
    const revision = state.revision + 1;
    if (local && data.trash) data = { ...data, trash: unexpired(data) };
    if (local)
      localStorage.setItem(
        "renttracker-v1",
        JSON.stringify({ data, revision }),
      );
    else {
      const table = cloud.from("portfolios");
      const { data: row, error } = await (
        state.revision
          ? table
              .update({ data, revision })
              .eq("owner", owner)
              .eq("revision", state.revision)
          : table.insert({ data, revision, owner: user.id })
      )
        .select("revision")
        .maybeSingle();
      if (error || !row)
        throw Error(
          error ? serviceError(error) : "Records changed or access ended. Reload before saving.",
        );
      // The other side hears about a manager's payments and voids, and about a landlord's new requests.
      const reported = db => active ? db.entries.length + db.entries.filter(e => e.voided).length : db.requests?.length || 0;
      if (reported(data) > reported(state.data)) {
        // The database trigger records the change. Cron retries if the immediate request fails.
        void pushRequest(cloud, "activity").catch(() => {});
      }
    }
    setState((previous) =>
      previous === state ? { ...state, data, revision } : previous,
    );
  }
  async function authenticate(e) {
    e.preventDefault();
    if (busy) return;
    if (mode !== "Sign in" && !validateNewPassword(e.currentTarget)) return;
    const { email, password } = Object.fromEntries(new FormData(e.currentTarget));
    const auth = cloud.auth;
    setBusy(true);
    setMessage("");
    setArriving(mode === "Sign in");
    try {
      const { data, error } = await (mode === "Sign in"
        ? auth.signInWithPassword({ email, password })
        : mode === "Register"
          ? auth.signUp({ email, password, options: { data: { language: language.code, languagePending: true },
              emailRedirectTo: new URLSearchParams(location.search).has("invitation") ? location.origin + location.pathname + "?invitation=" + encodeURIComponent(new URLSearchParams(location.search).get("invitation")) : undefined } })
          : auth.updateUser({ password }));
      // Supabase can mask a duplicate signup as a user with no identities.
      if (mode === "Register" && (
        error?.code === "user_already_exists" || error?.code === "email_exists" ||
        (!error && !data?.session && data?.user?.identities?.length === 0)
      )) {
        setMessage("User already registered");
        return;
      }
      setMessage(
        error
          ? (mode === "Sign in" ? signInError(error) : serviceError(error))
          : mode === "Register"
            ? "Check your email for a link."
            : "",
      );
      if (!error) setMode("Sign in");
      else setArriving(false);
    } catch (error) {
      setArriving(false);
      setMessage(serviceError(error));
    } finally {
      setBusy(false);
    }
  }
  if (!language.ready) return arriving
    ? <Evening mood="happy"><div role="status">{tr("Loading…")}</div></Evening>
    : <main className="auth"><Brand /></main>;
  if (user?.user_metadata?.languagePending && mode !== "New password") {
    return (
      <main className="auth">
        <Brand />
        <form onSubmit={event => {
          event.preventDefault();
          if (!language.busy) language.select(event.currentTarget.elements.language.value);
        }}>
          <h1>{tr("Choose your language")}</h1>
          <label className="language">
            <select name="language" aria-label={tr("Language")} defaultValue={language.code} disabled={language.busy}>
              {Object.entries(languages).map(([code, { name }]) =>
                <option key={code} value={code} lang={code}>{name}</option>)}
            </select>
          </label>
          {language.failed && <small role="alert">{tr("Could not load or sync language.")}</small>}
          <button className="primary" disabled={language.busy}>
            {language.busy ? tr("Please wait…") : tr("Continue")}
          </button>
        </form>
      </main>
    );
  }
  if (
    user &&
    mode !== "New password" &&
    state &&
    (local || (state.owner === owner && state.viewer === user.id))
  )
    return (
      <LanguageContext.Provider value={language}>
        <Workspace
          key={user.id + owner}
          shared={active}
          returnHome={() => switchPortfolio(null)}
          access={cloud && !active && (
            <SharedAccess cloud={cloud} user={user} open={switchPortfolio}
              ensurePortfolio={() => state.revision ? undefined : save(state.data)} />
          )}
          sample={sample}
          cloud={cloud}
          db={state.data}
          save={save}
          today={today}
          user={user}
          brand={<Brand />}
          settings={() => {
            setMode("New password");
            setMessage("");
          }}
          logout={async () => {
            await clearDevice(cloud);
            await cloud.auth.signOut();
            setState(null);
            setMessage("");
          }}
        />
      </LanguageContext.Provider>
    );
  if (user === null && view === "home")
    return (
      <LanguageContext.Provider value={language}>
        <Home signIn={() => visit("sign-in")} tryDemo={() => visit("demo")} />
      </LanguageContext.Provider>
    );
  if (user === null && view === "demo" && today)
    return (
      <LanguageContext.Provider value={language}>
        <Workspace guest sample={sample} today={today} user={{ id: "guest" }} brand={<Brand />}
          returnHome={() => visit("home")} />
      </LanguageContext.Provider>
    );
  const form = (
    <>
      <LanguageContext.Provider value={language}>
        <LanguageSelector />
      </LanguageContext.Provider>
      {!cloud && !local ? (
        tr("Configure Supabase to enable accounts.")
      ) : user === undefined || (user && mode !== "New password") ? (
        <div role="status">
          {tr(msg) || tr("Loading…")}
          {msg && user && (
            <>
              <button onClick={() => setAttempt(n => n + 1)}>{tr("Try again")}</button>
              {active && <button onClick={() => switchPortfolio(null)}>{tr("Return to my portfolio")}</button>}
            </>
          )}
        </div>
      ) : mode === "Reset password" ? (
        <ResetRequest auth={cloud.auth} initialEmail={resetEmail} onSignIn={() => setMode("Sign in")} />
      ) : (
        <form onInvalid={validationMessage} onSubmit={authenticate}>
          <h1>{tr(mode)}</h1>
          {mode !== "New password" && (
            <ProviderSignIn auth={cloud.auth} language={language.code} disabled={busy}
              onError={error => setMessage(error ? serviceError(error) : "")} />
          )}
          {mode !== "New password" && (
            <label>
              {tr("Email")}
              <input required name="email" type="email" autoComplete="email" />
            </label>
          )}
          {mode === "Sign in" ? (
            <PasswordField name="password" label={tr("Password")} minLength={8} autoComplete="current-password" />
          ) : (
            <NewPasswordFields label={mode === "Register" ? tr("Password") : tr("New password")} />
          )}
          <button disabled={busy} className="primary">
            {busy ? tr("Please wait…") : tr(mode)}
          </button>
          <p role="status">{tr(msg)}</p>
          {user ? (
            <button
              disabled={busy}
              type="button"
              onClick={() => {
                setMode("Sign in");
                setMessage("");
              }}
            >
              {tr("Back to workspace")}
            </button>
          ) : (
            ["Sign in", "Register", "Reset password"]
              .filter((x) => x !== mode)
              .map((x) => (
                <button
                  type="button"
                  disabled={busy}
                  key={x}
                  onClick={event => {
                    if (x === "Reset password") setResetEmail(event.currentTarget.form.elements.email.value);
                    setMode(x);
                    setMessage("");
                  }}
                >
                  {tr(x)}
                </button>
              ))
          )}
        </form>
      )}
    </>
  );
  // A signed-in reload or password change keeps the plain card.
  if (user === undefined || (user && !arriving)) return <main className="auth"><Brand />{form}</main>;
  return (
    <Evening home={() => visit("home")}
      mood={(user && !msg) || msg === "Check your email for a link." ? "happy" : msg ? "sad" : "calm"}>
      {form}
    </Evening>
  );
}
