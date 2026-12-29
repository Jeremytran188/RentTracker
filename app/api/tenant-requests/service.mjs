import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { categories, statuses } from "../../work.mjs";

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const headers = { "Cache-Control": "private, no-store" };
const fail = status => new Response(null, { status, headers });

export async function tenantResponse(request, env, http = fetch) {
  const { NEXT_PUBLIC_SUPABASE_URL: base, SUPABASE_SECRET_KEY: key } = env;
  if (!base || !key) return fail(503);
  if (!request.headers.get("content-type")?.startsWith("application/json") ||
      Number(request.headers.get("content-length")) > 16000) return fail(400);
  const body = await request.json().catch(() => null);
  if (typeof body?.owner !== "string" || !uuid.test(body.owner) ||
      typeof body.token !== "string" || !uuid.test(body.token)) return fail(400);
  let submission = null;
  if (body.submission !== undefined) {
    const input = body.submission;
    if (typeof input?.title !== "string" || !input.title.trim() || input.title.length > 120 ||
        typeof input.description !== "string" || input.description.length > 2000 ||
        typeof input.key !== "string" || !uuid.test(input.key) || !categories.includes(input.category)) return fail(400);
    submission = { title: input.title.trim(), category: input.category, description: input.description.trim(), key: input.key };
  }
  try {
    const cloud = createClient(base, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: http },
    });
    const { data } = await cloud.rpc("tenant_requests", {
      account_id: body.owner, link_hash: createHash("sha256").update(body.token).digest("hex"), submission,
    }).throwOnError();
    if (!data) return fail(404);
    if (data.limited) return fail(429);
    const rows = data.requests.map(({ title, status, created }) => ({
      title: String(title), status: statuses.includes(status) ? status : "New", created: Number(created),
    }));
    return Response.json(rows, { headers });
  } catch { return fail(502); }
}
