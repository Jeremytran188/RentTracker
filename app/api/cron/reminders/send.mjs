import { createClient } from "@supabase/supabase-js";
import nodemailer from "nodemailer";
import { setTimeout as delay } from "node:timers/promises";
import { add, ledger, sum } from "../../../ledger.mjs";
import { dashboardData } from "../../../dashboard-data.mjs";
import { preference, translator } from "../../../i18n.mjs";
import { remindersConfigured } from "../../reminders/config.mjs";

export async function digest(db, today, language, url) {
  const { charges } = ledger(db, add(today, 365));
  const { groups, ending } = dashboardData(charges, [], db.agreements, today);
  if (!groups.All.length && !ending.length) return null;

  const code = preference(language);
  const t = await translator(code);
  const usd = new Intl.NumberFormat(code, { style: "currency", currency: "USD" });
  const lines = [];
  for (const [period, rows] of [
    ["Overdue", groups.Overdue], ["Due today", groups["Due today"]], ["Next 7 days", groups.Upcoming],
  ]) {
    if (!rows.length) continue;
    lines.push(t(period));
    for (const type of ["Rent", "Bill"]) {
      const items = rows.filter(row => row.type === type);
      if (items.length) {
        const amount = sum(items, "left");
        if (!Number.isSafeInteger(amount)) throw Error("Invalid balance");
        lines.push(`${t(type === "Rent" ? "Rent" : "Bills")} (${items.length}) · ${usd.format(amount / 100)}`);
      }
    }
    lines.push("");
  }
  if (ending.length) lines.push(`${t("Agreements ending within 30 days")} · ${ending.length}`, "");
  lines.push(t("Dashboard"), url, "", t("To stop these emails, turn off email reminders in Settings."));
  return {
    subject: `Rent Tracker · ${t("Daily summary")} · ${today}`,
    text: lines.join("\n"),
  };
}

// SMTP has no idempotency key. Claim the day only if the snapshot is still current.
async function sendGmail(cloud, transport, sender, row, today, message) {
  const claim = cloud.from("email_reminders").update({ last_sent_on: today })
    .eq("owner", row.owner).eq("enabled", true);
  const current = row.last_sent_on ? claim.eq("last_sent_on", row.last_sent_on)
    : claim.is("last_sent_on", null);
  const { data } = await current.select("owner").maybeSingle().throwOnError();
  if (!data) return false;
  try {
    await transport.sendMail({
      from: { name: "Rent Tracker", address: sender },
      to: { address: row.email, name: "" },
      ...message,
    });
    return true;
  } catch (error) {
    await cloud.from("email_reminders").update({ last_sent_on: row.last_sent_on })
      .eq("owner", row.owner).eq("last_sent_on", today).throwOnError();
    throw error;
  }
}

export async function runReminders(request, env, http = fetch, now = new Date(), createTransport = nodemailer.createTransport) {
  if (!env.CRON_SECRET || request.headers.get("authorization") !== `Bearer ${env.CRON_SECRET}`)
    return new Response(null, { status: 401 });
  if (!remindersConfigured(env)) return new Response(null, { status: 503 });

  const counts = { sent: 0, skipped: 0, failed: 0 };
  try {
    const cloud = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: http },
    });
    const gmail = env.GMAIL_USER && createTransport({
      service: "gmail",
      auth: { user: env.GMAIL_USER, pass: env.GMAIL_APP_PASSWORD.replace(/\s/g, "") },
      connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
    });
    let cursor = null;
    let nextSend = 0;
    while (true) {
      const { data } = await cloud.rpc("reminder_recipients", { after_owner: cursor }).throwOnError();
      if (!data.length) break;
      for (const row of data) {
        cursor = row.owner;
        try {
          const today = now.toLocaleDateString("sv-SE", { timeZone: row.time_zone });
          const message = row.last_sent_on >= today ? null :
            await digest(row.data, today, row.language, env.RENTTRACKER_URL);
          if (!message) {
            counts.skipped++;
            continue;
          }
          if (gmail) {
            const sent = await sendGmail(cloud, gmail, env.GMAIL_USER, row, today, message);
            counts[sent ? "sent" : "skipped"]++;
            continue;
          }
          // Pace provider requests and deduplicate overlapping runs or a failed DB write.
          if (nextSend > Date.now()) await delay(nextSend - Date.now());
          nextSend = Date.now() + 150;
          const result = await http("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${env.RESEND_API_KEY}`,
              "Content-Type": "application/json",
              "Idempotency-Key": `renttracker/${row.owner}/${today}`,
            },
            body: JSON.stringify({ from: env.REMINDER_FROM, to: [row.email], ...message }),
            signal: AbortSignal.timeout(10000),
          });
          if (!result.ok || !(await result.json()).id) throw Error("Email request failed");
          await cloud.from("email_reminders").update({ last_sent_on: today })
            .eq("owner", row.owner).throwOnError();
          counts.sent++;
        } catch {
          counts.failed++;
        }
      }
    }
  } catch {
    return Response.json({ ...counts, error: "Recipient lookup failed" }, { status: 502 });
  }
  return Response.json(counts, { status: counts.failed ? 502 : 200 });
}
