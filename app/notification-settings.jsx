import { useEffect, useState } from "react";
import { Bell, Share } from "lucide-react";
import { tr, locale } from "./i18n.mjs";
import { defaultsFor, topics, topicsFor } from "./notifications.mjs";
import { clearDevice, pushRequest } from "./notification-client.mjs";
import styles from "./notification-settings.module.css";

function environment() {
  const installed = navigator.standalone || matchMedia("(display-mode: standalone)").matches;
  const apple = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (apple && !installed) return "install";
  if (!window.isSecureContext || !navigator.serviceWorker || !window.PushManager || !window.Notification) return "unsupported";
  return Notification.permission === "denied" ? "blocked" : "ready";
}

const explanations = {
  unsupported: "Push notifications are unavailable in this browser.",
  blocked: "Allow notifications in your device or browser settings, then reload.",
  unconfigured: "Push notifications are not configured on this server.",
  failed: "Could not load reminders.",
  loading: "Loading…",
};
const description = "Get one daily alert for rent, bills, requests and agreement dates. No alerts on quiet days.";

function registrationHelp(error) {
  if (Notification.permission === "denied") return explanations.blocked;
  if (error.name === "NotAllowedError" && Notification.permission === "default")
    return "Allow notifications for RentTracker when your browser asks, then try again.";
  if (navigator.brave?.isBrave && !/Android|iPhone|iPad|iPod/.test(navigator.userAgent))
    return "Brave couldn’t register this device. Check “Use Google services for push messaging” at brave://settings/privacy. If you enable it, relaunch Brave and try again.";
  return "Your browser couldn’t register this device. Check notification permissions and your connection, then try again.";
}

// Each portfolio has its own settings on a device. Shared is set while a manager has a landlord's portfolio open.
export default function NotificationSettings({ cloud, user, shared, badge, settings, suggest }) {
  const portfolio = shared?.owner || user.id;
  const request = (action, sub, values) => pushRequest(cloud, action, sub, { ...values, portfolio });
  const [state, setState] = useState("loading");
  const [device, setDevice] = useState(null);
  const [prefs, setPrefs] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [help, setHelp] = useState("");
  const [dismissed, setDismissed] = useState(false);
  const [retry, setRetry] = useState(0);
  const hideKey = "renttracker-push-dismissed:" + user.id + (shared ? "/" + shared.owner : "");
  useEffect(() => { setMessage(""); }, [settings]);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), 4500);
    return () => clearTimeout(timer);
  }, [message]);

  useEffect(() => {
    let alive = true;
    async function init() {
      try { setDismissed(!!localStorage.getItem(hideKey)); } catch {}
      const mode = environment();
      const { publicKey } = await (await fetch("/api/push")).json();
      if (!alive) return;
      if (!publicKey || mode !== "ready") return setState(publicKey ? mode : "unconfigured");
      await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
      const registration = await navigator.serviceWorker.ready;
      let sub = await registration.pushManager.getSubscription();
      let saved = null;
      if (sub && alive) {
        saved = await request("read", sub);
        if (!alive) return;
        if (!saved) {
          await sub.unsubscribe();
          sub = null;
        } else if (!saved.options) {
          saved = null; // Only another portfolio uses this subscription. Keep it.
        } else {
          const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
          if (saved.timeZone !== timeZone) {
            saved = { ...saved, timeZone };
            await request("save", sub, saved);
          }
        }
      }
      if (!alive) return;
      const key = Uint8Array.from(atob(publicKey.replaceAll("-", "+").replaceAll("_", "/") + "="), c => c.charCodeAt(0));
      setDevice({ registration, key, sub });
      setPrefs(saved);
      setState("ready");
    }
    init().catch(() => { if (alive) setState("failed"); });
    return () => { alive = false; };
  }, [cloud, hideKey, retry]);

  useEffect(() => {
    // The app icon counts the person's own portfolio only.
    if (state !== "ready" || shared) return;
    const result = prefs && badge ? navigator.setAppBadge?.(badge) : navigator.clearAppBadge?.();
    result?.catch(() => {});
  }, [state, prefs, badge, shared]);

  function dismiss() {
    setDismissed(true);
    try { localStorage.setItem(hideKey, "1"); } catch {}
  }

  async function change(action, next) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    setHelp("");
    try {
      if (action === "remove") {
        // Another portfolio may still send alerts to this device.
        if (!await request(action, device.sub)) {
          await clearDevice();
          setDevice({ ...device, sub: null });
        }
        setPrefs(null);
        dismiss();
      } else if (action === "test") {
        await request(action, device.sub);
        setMessage("Test notification sent.");
      } else {
        let sub = device.sub;
        if (!sub) {
          // Start in the tap handler on iOS. Browser registration can fail before any API request.
          try {
            sub = await device.registration.pushManager.subscribe({
              userVisibleOnly: true, applicationServerKey: device.key,
            });
          } catch (error) {
            setHelp(registrationHelp(error));
            return;
          }
        }
        const updated = { ...next, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
        try { await request("save", sub, updated); }
        catch (error) {
          if (!device.sub) await sub.unsubscribe();
          throw error;
        }
        setDevice({ ...device, sub });
        setPrefs(updated);
        setMessage("Reminders saved.");
      }
    } catch (error) {
      if (error.message === "410") {
        await clearDevice();
        setDevice({ ...device, sub: null });
        setPrefs(null);
      }
      if (Notification.permission === "denied") setState("blocked");
      setMessage(error.message === "429" && action === "test" ? "Wait one minute before testing again."
        : "Request failed. Please try again.");
    } finally { setBusy(false); }
  }

  const prompt = suggest && !dismissed && !prefs && (["install", "ready"].includes(state) || !!message);
  if (!settings && suggest && prefs && message === "Reminders saved.") {
    return <div role="status" className="toast">{tr(message)}</div>;
  }
  if (!settings && !prompt) return null;
  const enable = <button className="primary" disabled={busy} onClick={() =>
    change("save", { hour: 9, options: defaultsFor(!!shared) })}>{tr("Turn on reminders")}</button>;
  const install = <div className={styles.install}>
    <p><Share size={16} aria-hidden="true" /> {tr("In Safari, tap Share, then Add to Home Screen.")}</p>
    <p>{tr("Enable Open as Web App and tap Add. Open RentTracker from your Home Screen, then turn on reminders in Settings.")}</p>
  </div>;
  return <article className={settings ? styles.panel : styles.prompt}>
    <header><h2><Bell size={18} aria-hidden="true" /> {tr(settings ? "Notifications" : "Stay on top of rent")}</h2></header>
    <div className={styles.content}>
      {explanations[state] ? <p>{tr(explanations[state])}</p> : <p>{tr(description)}</p>}
      {state === "failed" && <button onClick={() => { setState("loading"); setRetry(retry + 1); }}>{tr("Retry")}</button>}
      {state === "install" && install}
      {state === "ready" && !prefs && /Android/.test(navigator.userAgent) && !matchMedia("(display-mode: standalone)").matches &&
        <p>{tr("To install, open your browser menu and choose Add to Home screen.")}</p>}
      {state === "ready" && prefs && <>
        <label className={styles.hour}>
          <span>{tr("Reminder time")}<small>{prefs.timeZone}</small></span>
          <select disabled={busy} value={prefs.hour} onChange={e => change("save", { ...prefs, hour: Number(e.target.value) })}>
            {Array.from({ length: 24 }, (_, hour) => <option key={hour} value={hour}>
              {new Date(2026, 0, 1, hour).toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit" })}
            </option>)}
          </select>
        </label>
        <div className={styles.grid}>
          {topicsFor(!!shared).map(key => <label key={key}>
            {tr(topics[key])}
            <input type="checkbox" role="switch" disabled={busy} checked={prefs.options[key]}
              onChange={e => change("save", { ...prefs, options: { ...prefs.options, [key]: e.target.checked } })} />
          </label>)}
        </div>
        <small>{tr(shared ? "These settings apply to this shared portfolio on this device. New request alerts arrive immediately."
          : "These settings apply to your portfolio on this device. Manager payment alerts arrive immediately.")}</small>
      </>}
      <div className={styles.actions}>
        {state === "ready" && (!prefs ? enable : <>
          <button disabled={busy} onClick={() => change("test")}>{tr("Send test notification")}</button>
          <button disabled={busy} onClick={() => change("remove")}>{tr("Turn off reminders")}</button>
        </>)}
        {!settings && <button disabled={busy} onClick={dismiss}>{tr("Maybe later")}</button>}
      </div>
      {help && <p role="alert">{tr(help)}</p>}
      {message && <p role="status">{tr(message)}</p>}
    </div>
  </article>;
}
