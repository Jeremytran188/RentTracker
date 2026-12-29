import { createClient } from "@supabase/supabase-js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { isDeepStrictEqual } from "node:util";
import { empty } from "../../app/ledger.mjs";

async function request(operation, query) {
  const { data, error } = await query;
  if (error) {
    const reason = error.code || error.status || "network error";
    throw new Error(`${operation} failed (${reason})`);
  }
  return data;
}

async function cleanup({ label, client, table, expected }) {
  try {
    if (!expected) return;
    // Only clear the exact test document, preserving any concurrent edits.
    await request(
      `${label} cleanup`,
      table()
        .update({ data: empty(), revision: expected.revision + 1 })
        .eq("owner", expected.owner)
        .eq("data", JSON.stringify(expected.data))
        .select("revision")
        .single(),
    );
  } finally {
    await request(`${label} logout`, client.auth.signOut({ scope: "local" }));
  }
}

const readOnly = process.env.ISOLATION_READ_ONLY === "1";
test(readOnly ? "hosted read isolation and schema" : "two hosted Supabase logins can read and update only their own portfolios", async (t) => {
  const { NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_ANON_KEY: key } = process.env;
  const accounts = ["A", "B"].map((label) => ({
    label,
    email: process.env[`TEST_${label}_EMAIL`],
    password: process.env[`TEST_${label}_PASSWORD`],
  }));
  assert.ok(
    url && key && accounts.every((a) => a.email && a.password),
    "Configure .env.local and .env.isolation.local as described in README.md.",
  );
  assert.ok(
    /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url),
    "Use the hosted development project URL.",
  );
  assert.ok(
    key.startsWith("sb_publishable_") ||
      (key.startsWith("eyJ") &&
        JSON.parse(Buffer.from(key.split(".")[1], "base64url")).role === "anon"),
    "Use a publishable or anon key.",
  );

  t.after(() => Promise.all(accounts.filter((a) => a.client).map(cleanup)));
  for (const account of accounts) {
    const { label, email, password } = account;
    const client = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        storageKey: `test-${label}`,
      },
    });
    const { user } = await request(
      `${label} login`,
      client.auth.signInWithPassword({ email, password }),
    );
    account.client = client;
    account.owner = user.id;
    account.table = () => client.from("portfolios");
    account.original = await request(
      `${label} preflight`,
      account.table().select(readOnly ? "owner" : "*").eq("owner", user.id).maybeSingle(),
    );
    if (readOnly) continue;
    assert.ok(
      !account.original || isDeepStrictEqual(account.original.data, empty()),
      `Use an empty test account for ${label}.`,
    );
  }
  assert.ok(accounts[0].owner !== accounts[1].owner, "Use two different accounts.");
  if (readOnly) {
    for (const account of accounts) {
      const other = accounts.find(a => a !== account);
      const rows = await request("cross-owner read", account.table().select("owner").eq("owner", other.owner));
      assert.equal(rows.length, 0, "Unexpected access between test accounts");
      t.diagnostic(`${account.label} login passed, own row ${account.original ? "present" : "absent"}, other row invisible`);
      assert.ok(account.original, "Both accounts need existing rows to prove read isolation");
    }
    const anon = createClient(url, key, { auth: { persistSession: false } });
    const issues = [];
    for (const table of ["portfolios", "portfolio_managers", "email_reminders"]) {
      const { error } = await accounts[0].client.from(table).select("owner").limit(0);
      if (error) issues.push(`${table}: authenticated select failed (${error.code || "network"})`);
      const result = await anon.from(table).select("owner").limit(0);
      if (result.error?.code !== "42501") issues.push(`${table}: anonymous denial unconfirmed (${result.error?.code || "allowed"})`);
    }
    assert.equal(issues.length, 0, issues.join(", "));
    return;
  }

  for (const account of accounts) {
    const { label, owner, table, original } = account;
    const data = empty();
    // Use temporary metadata so cleanup never has to delete a property or bypass retention.
    data.isolationTest = randomUUID();
    const revision = (original?.revision ?? 0) + 1;
    const write = original
      ? table().update({ data, revision }).eq("owner", owner).eq("revision", original.revision)
      : table().insert({ owner, data, revision });
    await request(`${label} save`, write.select("revision").single());
    account.expected = { owner, data, revision };
  }

  for (const { label, owner, table } of accounts) {
    const other = accounts.find((account) => account.owner !== owner);
    const visible = await request(`${label} list`, table().select("owner").limit(2));
    assert.ok(visible.length === 1 && visible[0].owner === owner, `${label} must see only its own row`);
    const read = await request(
      `${label} direct read`,
      table().select("owner").eq("owner", other.owner),
    );
    assert.equal(read.length, 0, `${label} could read another portfolio`);
    const changed = await request(
      `${label} direct update`,
      table()
        .update({ revision: other.expected.revision + 1 })
        .eq("owner", other.owner)
        .eq("revision", other.expected.revision)
        .select("owner"),
    );
    assert.equal(changed.length, 0, `${label} could update another portfolio`);
  }
  for (const { label, owner, table, expected } of accounts) {
    const row = await request(
      `${label} verification`,
      table().select().eq("owner", owner).single(),
    );
    assert.ok(isDeepStrictEqual(row, expected), `${label} portfolio changed unexpectedly`);
  }
});
