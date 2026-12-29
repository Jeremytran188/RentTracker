import { createHash, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { sendNotification } from "web-push";
import { preference, translator } from "../../i18n.mjs";
import { defaults } from "../../notifications.mjs";
import { digest } from "./digest.mjs";

const status = code => new Response(null, { status: code });

export function configured(env) {
  return Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.SUPABASE_SECRET_KEY && env.CRON_SECRET &&
    /^(mailto:|https:\/\/).+/.test(env.VAPID_SUBJECT) &&
    /^[\w-]{87}$/.test(env.VAPID_PUBLIC_KEY) && /^[\w-]{43}$/.test(env.VAPID_PRIVATE_KEY));
}

function database(env, http) {
  return createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: http },
  });
}

// Never use an arbitrary client-provided URL as an outbound push destination.
export function subscriptionFor(input) {
  const { endpoint, keys } = input || {};
  if (typeof endpoint !== "string" || endpoint.length > 2048 || !URL.canParse(endpoint)) return null;
  const url = new URL(endpoint);
  if (url.href !== endpoint || url.protocol !== "https:" || url.port || url.username || url.password ||
      url.hash || url.pathname === "/" || !(
        ["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"].includes(url.hostname) ||
        /^[a-z0-9-]+\.notify\.windows\.com$/.test(url.hostname)
      )) return null;
  if (typeof keys?.p256dh !== "string" || !/^B[\w-]{86}$/.test(keys.p256dh) ||
      typeof keys.auth !== "string" || !/^[\w-]{22}$/.test(keys.auth)) return null;
  return { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

async function deliver(cloud, env, row, message, send) {
  const subscription = subscriptionFor(row.subscription);
  if (!subscription) throw Error("Invalid subscription");
  try {
    await send(subscription, JSON.stringify(message), {
      vapidDetails: { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT },
      TTL: message.target === "test" ? 60 : 3600, timeout: 8000,
    });
    return true;
  } catch (error) {
    if (![404, 410].includes(error.statusCode)) throw error;
    await cloud.from("push_devices").delete().eq("id", row.id).eq("version", row.version).throwOnError();
    return false;
  }
}

export async function manage(request, env, http = fetch, send = sendNotification) {
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return status(401);
  if (!env.SUPABASE_SECRET_KEY || !env.NEXT_PUBLIC_SUPABASE_URL) return status(503);
  if (Number(request.headers.get("content-length")) > 8192) return status(413);
  const body = await request.json().catch(() => null);
  if (!body || !["read", "save", "remove", "test", "activity"].includes(body.action)) return status(400);
  if (!configured(env) && body.action !== "remove") return status(503);
  const cloud = database(env, http);
  try {
    const { data: { user } } = await cloud.auth.getUser(token);
    if (!user?.email_confirmed_at) return status(403);
    if (body.action === "activity") {
      await dispatch(cloud, env, user.id, send);
      return status(204);
    }
    const subscription = subscriptionFor(body.subscription);
    if (!subscription) return status(400);
    const id = createHash("sha256").update(subscription.endpoint).digest("hex");
    const owned = query => query.eq("owner", user.id).eq("id", id);
    const devices = () => cloud.from("push_devices");
    const { data: row } = await owned(devices().select()).maybeSingle().throwOnError();
    if (row && (row.subscription.keys.auth !== subscription.keys.auth ||
        row.subscription.keys.p256dh !== subscription.keys.p256dh)) return status(403);
    if (body.action === "read") {
      return Response.json(row ? { options: { requests: false, ...row.options }, hour: row.send_hour, timeZone: row.time_zone } : null);
    }
    if (body.action === "remove") {
      await owned(devices().delete()).throwOnError();
      return status(204);
    }
    if (body.action === "test") {
      if (!row) return status(410);
      const cutoff = new Date(Date.now() - 60000).toISOString();
      const { data } = await owned(devices().update({ last_test: new Date().toISOString() }))
        .or(`last_test.is.null,last_test.lt.${cutoff}`).select("id").maybeSingle().throwOnError();
      if (!data) return status(429);
      const t = await translator(preference(user.user_metadata?.language, row.language));
      const sent = await deliver(cloud, env, row, {
        title: "RentTracker", body: t("Reminders are working on this device."), target: "test", tag: "test",
      }, send);
      return status(sent ? 204 : 410);
    }

    const { options, hour, timeZone } = body;
    if (!Number.isInteger(hour) || hour < 0 || hour > 23 || typeof timeZone !== "string" ||
        !timeZone || timeZone.length > 100 || !Object.keys(defaults).every(k => typeof options?.[k] === "boolean"))
      return status(400);
    try { new Intl.DateTimeFormat("en", { timeZone }); } catch { return status(400); }
    const fields = {
      options: Object.fromEntries(Object.keys(defaults).map(k => [k, options[k]])),
      time_zone: timeZone, send_hour: hour, language: preference(body.language), version: randomUUID(),
      ...(!options.manager && { pending: [], actor: null }),
    };
    if (row) await owned(devices().update(fields)).select("id").single().throwOnError();
    else {
      const { count } = await devices().select("id", { count: "exact", head: true })
        .eq("owner", user.id).throwOnError();
      if (count >= 20) return status(429);
      await devices().insert({ id, owner: user.id, subscription, ...fields }).throwOnError();
    }
    return status(204);
  } catch {
    return status(502);
  }
}

async function dispatch(cloud, env, manager, send) {
  const counts = { sent: 0, skipped: 0, failed: 0 };
  const at_time = new Date().toISOString();
  let after_id = "";
  while (true) {
    const { data: rows } = await cloud.rpc("push_recipients", { after_id, manager_id: manager, at_time }).throwOnError();
    if (!rows.length) break;
    for (const row of rows) {
      after_id = row.id;
      try {
        const message = await digest(row);
        if (!message && !row.pending.length) { counts.skipped++; continue; }
        // Claim this exact snapshot once, including concurrent cron and manager requests.
        const version = randomUUID();
        const changes = { version, pending: [], ...(row.scheduled && message && { last_sent: row.today }) };
        const update = (fields, expected) => cloud.from("push_devices").update(fields)
          .eq("id", row.id).eq("version", expected);
        const { data } = await update(changes, row.version).select("id").maybeSingle().throwOnError();
        if (!data || !message) { counts.skipped++; continue; }
        try {
          const sent = await deliver(cloud, env, { ...row, version }, message, send);
          counts[sent ? "sent" : "skipped"]++;
        } catch (error) {
          await update({ last_sent: row.last_sent, pending: row.pending, version: randomUUID() }, version).throwOnError();
          throw error;
        }
      } catch { counts.failed++; }
    }
    if (rows.length < 25) break;
  }
  return counts;
}

export async function scheduledPush(request, env, http = fetch, send = sendNotification) {
  if (!env.CRON_SECRET || request.headers.get("authorization") !== "Bearer " + env.CRON_SECRET) return status(401);
  if (!configured(env)) return status(503);
  try {
    const counts = await dispatch(database(env, http), env, null, send);
    return Response.json(counts, { status: counts.failed ? 502 : 200 });
  } catch { return status(502); }
}
