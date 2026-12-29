import { createClient } from "@supabase/supabase-js";

export async function purge(request, env, http = fetch) {
  const { CRON_SECRET, NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY } = env;
  if (!CRON_SECRET || request.headers.get("authorization") !== "Bearer " + CRON_SECRET)
    return new Response(null, { status: 401 });
  if (!NEXT_PUBLIC_SUPABASE_URL || !SUPABASE_SECRET_KEY) return new Response(null, { status: 503 });
  try {
    const db = createClient(NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: http },
    });
    const { data } = await db.rpc("purge_recycle_bin").throwOnError();
    return Response.json({ portfolios: data });
  } catch { /* Do not expose upstream credentials or response details. */ }
  return new Response(null, { status: 502 });
}
