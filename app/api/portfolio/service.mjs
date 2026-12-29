const headers = { "Cache-Control": "private, no-store" };
const failure = status => new Response(null, { status, headers });

// The caller's bearer token and the public key keep the same row policies as a browser read.
export async function portfolioResponse(request, env, http = fetch) {
  const authorization = request.headers.get("authorization");
  if (!/^Bearer \S+$/i.test(authorization ?? "")) return failure(401);
  const owner = new URL(request.url).searchParams.get("owner");
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(owner)) return failure(400);
  const { NEXT_PUBLIC_SUPABASE_URL: base, NEXT_PUBLIC_SUPABASE_ANON_KEY: apikey } = env;
  if (!base || !apikey) return failure(503);
  try {
    const url = new URL("/rest/v1/portfolios", base);
    url.searchParams.set("select", "data,revision");
    url.searchParams.set("owner", "eq." + owner);
    const response = await http(url, {
      headers: { authorization, apikey },
      cache: "no-store", redirect: "error",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(10000)]),
    });
    if (!response.ok) return failure([401, 403].includes(response.status) ? response.status : 502);
    const rows = await response.json();
    if (!Array.isArray(rows) || rows.length > 1 ||
        (rows.length && (!rows[0]?.data || !Number.isSafeInteger(rows[0].revision)))) return failure(502);
    return Response.json(rows[0] ?? null, { headers });
  } catch {
    return failure(502);
  }
}
