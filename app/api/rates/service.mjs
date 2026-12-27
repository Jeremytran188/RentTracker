import { createClient } from "@supabase/supabase-js";
import { currencies } from "../../currency.mjs";
import { iso, add } from "../../ledger.mjs";

const validDay = d => /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) && iso(new Date(d)) === d;
const endpoint = "https://api.frankfurter.dev/v2/rates?";
const key = row => row.date + row.quote;

function database(env, http, key = env.SUPABASE_SECRET_KEY) {
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !key) return null;
  return createClient(env.NEXT_PUBLIC_SUPABASE_URL, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: http },
  });
}

async function provider(params, http, provisional = false) {
  const response = await http(endpoint + new URLSearchParams({ base: "USD", ...params }), {
    signal: AbortSignal.timeout(12000),
    ...(provisional ? { next: { revalidate: 3600 } } : { cache: "no-store" }),
  });
  if (!response.ok) throw Error("Rate lookup failed");
  const rows = await response.json();
  return rows.filter(r => r.base === "USD" && r.quote !== "USD" && currencies.includes(r.quote) && validDay(r.date) &&
    Number.isFinite(r.rate) && r.rate > 0).map(({ date, quote, rate }) => ({ date, quote, rate }));
}

// Keep the first completed daily observation. Never overwrite historical
// conversions when a provider revises a blend. Today's rates remain provisional.
async function store(db, rows) {
  if (db && rows.length) await db.from("exchange_rates").upsert(rows, {
    onConflict: "date,quote", ignoreDuplicates: true,
  }).throwOnError();
}

export async function dailyRates(request, env, http = fetch, now = new Date()) {
  if (!env.CRON_SECRET || request.headers.get("authorization") !== "Bearer " + env.CRON_SECRET)
    return new Response(null, { status: 401 });
  const db = database(env, http);
  if (!db) return new Response(null, { status: 503 });
  try {
    const date = add(iso(now), -1);
    const rows = (await provider({ date }, http)).filter(r => r.date === date);
    if (!rows.length) throw Error("Missing rates");
    await store(db, rows);
    return Response.json({ date, count: rows.length });
  } catch {
    return new Response(null, { status: 502 });
  }
}

export async function lookup(request, env, http = fetch, now = new Date()) {
  const query = new URL(request.url).searchParams;
  const from = query.get("from"), to = query.get("to");
  const quotes = [...new Set((query.get("quotes") || "").split(","))];
  const today = iso(now);
  if (!validDay(from) || !validDay(to) || from < "1948-01-01" || from > to ||
      to > add(today, 1) || to > add(from, 91) || quotes.length > 10 ||
      quotes.some(c => !currencies.includes(c) || c === "USD"))
    return new Response(null, { status: 400 });
  const db = database(env, http);
  const auth = db || database(env, http, env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  if (auth) {
    const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1];
    if (!token) return new Response(null, { status: 401 });
    const { data, error } = await auth.auth.getUser(token);
    if (error || !data.user) return new Response(null, { status: 401 });
  }
  const start = add(from, -7);
  const end = to > today ? today : to;
  const results = new Map();
  let persistent = !!db;
  async function cached() {
    if (!db) return;
    try {
      const { data } = await db.from("exchange_rates").select("date,quote,rate")
        .gte("date", start).lte("date", end).in("quote", quotes).throwOnError();
      for (const row of data) results.set(key(row), row);
    } catch { persistent = false; }
  }
  await cached();
  // One cache key for the current UTC day across all portfolios and pairs.
  if (end === today) {
    try {
      const rows = await provider({ date: today }, http, true);
      for (const row of rows) {
        if (quotes.includes(row.quote) && row.date === today) results.set(key(row), row);
      }
    } catch { /* Use a previous observation if today's feed is down. */ }
  }
  const missing = [];
  const firstDay = end === today && from >= today && quotes.some(c => !results.has(today + c))
    ? add(today, -1) : from;
  for (let day = firstDay; day <= end && day < today; day = add(day, 1))
    if (quotes.some(c => !results.has(day + c))) missing.push(day);
  if (missing.length) {
    const last = missing.at(-1);
    try {
      const rows = (await provider({ from: start, to: last, quotes: quotes.join(",") }, http))
        .filter(r => quotes.includes(r.quote) && r.date >= start && r.date <= end && !results.has(key(r)));
      for (const row of rows) results.set(key(row), row);
      const completed = rows.filter(row => row.date < today);
      if (persistent && completed.length) {
        await store(db, completed);
        await cached(); // An overlapping cron or reader may have inserted first.
      }
    } catch {
      // Keep partial and cached results. The client flags gaps and never
      // treats an unpriced amount as zero.
      persistent = false;
    }
  }
  return Response.json({ rows: [...results.values()], persistent }, {
    headers: { "Cache-Control": "private, max-age=900" },
  });
}
