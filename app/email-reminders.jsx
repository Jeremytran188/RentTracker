import { useEffect, useState } from "react";
import { locale, tr } from "./i18n.mjs";

export default function EmailReminders({ cloud, user }) {
  const [settings, setSettings] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  useEffect(() => {
    let current = true;
    async function load() {
      try {
        const response = await fetch("/api/reminders");
        if (!response.ok) throw Error();
        const { available } = await response.json();
        const { data, error } = await cloud.from("email_reminders")
          .select("enabled,time_zone").eq("owner", user.id).maybeSingle();
        if (current) {
          if (error && available) throw error;
          setSettings({ available, ...data });
        }
      } catch {
        if (current) setError("Request failed. Please try again.");
      }
    }
    load();
    return () => { current = false; };
  }, [cloud, user.id]);

  async function toggle() {
    setSaving(true);
    setError("");
    const next = { enabled: !settings.enabled, time_zone: zone, language: locale() };
    try {
      const table = cloud.from("email_reminders");
      const write = settings.enabled === undefined
        ? table.insert({ owner: user.id, ...next })
        : table.update(next).eq("owner", user.id);
      const { data } = await write.select("enabled,time_zone").single().throwOnError();
      setSettings({ ...settings, ...data });
    } catch {
      setError("Request failed. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  const enabled = settings?.enabled;
  const ready = settings?.available && user.email_confirmed_at;
  return (
    <article>
      <header><h2>{tr("Email reminders")}</h2></header>
      <div className="row notice">
        <div className="max-w-xl">
          <p>{tr("Get a daily summary of overdue rent and bills, payments due in the next 7 days and agreements ending within 30 days. No email on quiet days.")}</p>
          <small role="status">
            {!settings && !error && tr("Loading…")}
            {settings && !settings.available && tr("Email delivery is not configured.")}
            {settings?.available && !user.email_confirmed_at && tr("Verify your email to receive reminders.")}
            {ready && tr("{{email}} · Daily at 01:00 UTC · Dates in {{zone}}", {
              email: user.email, zone: enabled ? settings.time_zone : zone,
            })}
          </small>
          {error && <p role="alert">{tr(error)}</p>}
        </div>
        {(ready || enabled) && (
          <button className={enabled ? "" : "primary"} disabled={saving} onClick={toggle}>
            {saving ? tr("Saving…") : enabled ? tr("Turn off reminders") : tr("Turn on reminders")}
          </button>
        )}
      </div>
    </article>
  );
}
