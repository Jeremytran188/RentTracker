import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import { portfolioResponse } from "../app/api/portfolio/service.mjs";
import { readPortfolio } from "../app/portfolio-read.mjs";

const env = { NEXT_PUBLIC_SUPABASE_URL: "https://project.example.com", NEXT_PUBLIC_SUPABASE_ANON_KEY: "public" };
const owner = "11111111-2222-3333-4444-555555555555";
function request(id = owner, authorization = "Bearer example") {
  return new Request("https://app.example.com/api/portfolio?owner=" + encodeURIComponent(id), {
    headers: { authorization, cookie: "private", apikey: "untrusted" },
  });
}

test("portfolio relay reads only the requested owner under the caller's credentials", async () => {
  const row = { data: { agreements: [] }, revision: 2 };
  let sent;
  const response = await portfolioResponse(request(), env, async (url, init) => {
    sent = { url, init };
    return Response.json([row]);
  });
  assert.equal(sent.url.origin, env.NEXT_PUBLIC_SUPABASE_URL);
  assert.equal(sent.url.pathname, "/rest/v1/portfolios");
  assert.deepEqual(Object.fromEntries(sent.url.searchParams), { owner: "eq." + owner, select: "data,revision" });
  assert.deepEqual(sent.init.headers, { authorization: "Bearer example", apikey: "public" });
  assert.equal(sent.init.cache, "no-store");
  assert.equal(sent.init.redirect, "error");
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await response.json(), row);
});

test("invalid requests, rejected credentials and outages do not become empty portfolios", async () => {
  let sent = 0;
  const none = async () => { sent++; return Response.json([]); };
  assert.equal((await portfolioResponse(request(owner, ""), env, none)).status, 401);
  assert.equal((await portfolioResponse(request("anything"), env, none)).status, 400);
  assert.equal((await portfolioResponse(request(), {}, none)).status, 503);
  assert.equal(sent, 0);
  assert.equal(await (await portfolioResponse(request(), env, none)).json(), null);
  for (const status of [401, 403]) {
    const denied = await portfolioResponse(request(), env, async () => new Response("private", { status }));
    assert.equal(denied.status, status);
    assert.equal(await denied.text(), "");
  }
  for (const http of [async () => { throw Error("offline"); }, async () => Response.json([{}])]) {
    assert.equal((await portfolioResponse(request(), env, http)).status, 502);
  }
});

test("HTTP denials and cancelled reads do not trigger a second request", async () => {
  for (const cancelled of [false, true]) {
    const controller = new AbortController();
    if (cancelled) controller.abort();
    let attempts = 0;
    const cloud = createClient(env.NEXT_PUBLIC_SUPABASE_URL, "public", {
      auth: { persistSession: false, autoRefreshToken: false },
      accessToken: async () => "example",
      global: { fetch: async (_, { signal }) => {
        attempts++;
        signal.throwIfAborted();
        return Response.json({ message: "denied" }, { status: 403 });
      } },
    });
    const result = await readPortfolio(cloud, owner, controller.signal);
    assert.equal(result.status, cancelled ? 0 : 403);
    assert.equal(attempts, 1);
    assert.ok(result.error);
  }
});
