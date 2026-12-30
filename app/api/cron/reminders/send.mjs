import { createClient } from "@supabase/supabase-js";
import { deliver, gmailTransport, layout } from "../../mail.mjs";
import { setTimeout as delay } from "node:timers/promises";
import { codes, money, withCurrencies } from "../../../currency.mjs";
import { add, ledger, sum } from "../../../ledger.mjs";
import { dashboardData } from "../../../dashboard-data.mjs";
import { preference, translator } from "../../../i18n.mjs";
import { remindersConfigured } from "../../reminders/config.mjs";
import { deadline, requestLabel } from "../../../work.mjs";

export async function digest(db, today, language, url) {
  const { charges } = ledger(db.properties && db.rooms ? withCurrencies(db) : db, add(today, 365));
  const { groups, ending } = dashboardData(charges, [], db.agreements, today);
  const requests = (db.requests || []).filter(r => deadline(r, today));
  if (!groups.All.length && !ending.length && !requests.length) return null;

  const code = preference(language);
  const t = await translator(code);
  const sections = [];
  for (const [period, rows] of [
    ["Overdue", groups.Overdue], ["Due today", groups["Due today"]], ["Next 7 days", groups.Upcoming],
  ]) {
    if (!rows.length) continue;
    const lines = [];
    for (const type of ["Rent", "Bill"]) {
      for (const currency of codes(rows.filter(row => row.type === type))) {
        const items = rows.filter(row => row.type === type && row.currency === currency);
        const amount = sum(items, "left");
        if (!Number.isSafeInteger(amount)) throw Error("Invalid balance");
        lines.push(`${t(type === "Rent" ? "Rent" : "Bills")} (${items.length}) · ${money(amount, currency, code)}`);
      }
    }
    sections.push([t(period), lines, period === "Overdue" ? "#ac3328" : period === "Due today" ? "#905100" : "#096e5c"]);
  }
  if (ending.length) sections.push([t("Agreements ending within 30 days") + " · " + ending.length, [], "#405897"]);
  if (requests.length) sections.push([t("Request deadlines") + " · " + requests.length,
    ["Overdue", "Due soon"].map(key => t(requestLabel(key)) + " · " + requests.filter(r => deadline(r, today) === key).length), "#096e5c"]);
  const footer = t("To stop these emails, turn off email reminders in Settings.");
  const action = t("View dashboard");
  return {
    subject: `RentTracker · ${t("Daily summary")} · ${today}`,
    html: layout(code, t("Daily summary"), today, sections, action, url, footer),
    text: [...sections.map(([label, rows]) => [label, ...rows].join("\n")), action, url, footer].join("\n\n"),
  };
}

// SMTP has no idempotency key. Claim the day only if the snapshot is still current.
async function sendGmail(cloud, transport, env, row, today, message) {
  const claim = cloud.from("email_reminders").update({ last_sent_on: today })
    .eq("owner", row.owner).eq("enabled", true);
  const current = row.last_sent_on ? claim.eq("last_sent_on", row.last_sent_on)
    : claim.is("last_sent_on", null);
  const { data } = await current.select("owner").maybeSingle().throwOnError();
  if (!data) return false;
  try {
    await deliver(env, transport, row.email, message);
    return true;
  } catch (error) {
    await cloud.from("email_reminders").update({ last_sent_on: row.last_sent_on })
      .eq("owner", row.owner).eq("last_sent_on", today).throwOnError();
    throw error;
  }
}

export async function runReminders(request, env, http = fetch, now = new Date(), createTransport) {
  if (!env.CRON_SECRET || request.headers.get("authorization") !== `Bearer ${env.CRON_SECRET}`)
    return new Response(null, { status: 401 });
  if (!remindersConfigured(env)) return new Response(null, { status: 503 });

  const counts = { sent: 0, skipped: 0, failed: 0 };
  try {
    const cloud = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: http },
    });
    const gmail = gmailTransport(env, createTransport);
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
            const sent = await sendGmail(cloud, gmail, env, row, today, message);
            counts[sent ? "sent" : "skipped"]++;
            continue;
          }
          // Pace provider requests and deduplicate overlapping runs or a failed DB write.
          if (nextSend > Date.now()) await delay(nextSend - Date.now());
          nextSend = Date.now() + 150;
          await deliver(env, null, row.email, message, `renttracker/${row.owner}/${today}`, http);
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
