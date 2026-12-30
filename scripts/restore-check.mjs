import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";

// Only restore into an ephemeral instance. Keep row contents out of errors.
const db = new PGlite();
try {
  let encoded = "";
  for await (const chunk of process.stdin) encoded += chunk;
  const snapshot = JSON.parse(Buffer.from(encoded, "base64").toString("utf8"));
  const sql = path => readFile(new URL("../supabase/" + path, import.meta.url), "utf8");
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;`);
  for (const name of ["001_portfolios", "002_shared_access", "003_email_reminders", "005_currency", "006_web_push", "007_record_lifecycle", "008_requests", "009_expense_records", "010_manager_push", "011_remove_tenant_links"]) {
    await db.exec(await sql("migrations/" + name + ".sql"));
  }
  // The snapshot already contains historical events and recycle bin timestamps.
  // Only the isolated importer skips transition checks. Link and overlap checks stay on.
  const history = action => db.exec(`alter table portfolios ${action} trigger guard_portfolio_records;
    alter table portfolios ${action} trigger guard_expenses`);
  await history("disable");
  const counts = {};
  for (const [table, key] of [["auth.users", "id"], ["portfolios", "owner"],
    ["portfolio_managers", "id"], ["email_reminders", "owner"]]) {
    const rows = snapshot[table.replace("auth.", "")];
    if (!Array.isArray(rows)) throw Error();
    await db.query(`insert into ${table} select * from jsonb_populate_recordset(null::${table}, $1)`, [JSON.stringify(rows)]);
    const record = table === "auth.users" ? "to_jsonb(t) - 'raw_user_meta_data'" : "to_jsonb(t)";
    const result = await db.query(`select ${record} as doc from ${table} t order by ${key}`);
    const restored = result.rows.map(r => r.doc);
    for (const row of [...rows, ...restored]) {
      for (const field of ["email_confirmed_at", "expires_at"]) {
        if (row[field]) row[field] = new Date(row[field]).toISOString();
      }
    }
    if (!isDeepStrictEqual(restored, rows)) throw Error();
    counts[table] = rows.length;
  }
  await history("enable");
  await db.exec(await sql("check-access.sql"));
  console.log("Isolated restore and policy check passed", counts);
} catch {
  console.error("Restore failed. Check snapshot format, schema, identity links and policies.");
  process.exitCode = 1;
} finally {
  await db.close();
}
