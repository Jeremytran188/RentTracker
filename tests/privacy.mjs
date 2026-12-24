import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import test from "node:test";
import assert from "node:assert/strict";
import { empty } from "../app/ledger.mjs";
test("Postgres policies isolate two owners and validate links", async () => {
  const pg = new PGlite();
  try {
    const a = "11111111-1111-1111-1111-111111111111",
      b = "22222222-2222-2222-2222-222222222222";
    await pg.exec(`create role anon; create role authenticated;create schema auth;
 create table auth.users(id uuid primary key); insert into auth.users values ('${a}'),('${b}');
 create function auth.uid() returns uuid language sql stable as $$select current_setting('app.uid')::uuid$$;`);
    await pg.exec(
      await readFile("supabase/migrations/001_portfolios.sql", "utf8"),
    );
    await pg.exec(`set role authenticated;set app.uid='${a}'`);
    const insert = (data) =>
      pg.query("insert into portfolios(data) values($1)", [
        JSON.stringify(data),
      ]);
    await insert({
      ...empty(),
      properties: [{ id: "house" }, { id: "second" }],
      rooms: [
        { id: "r", property: "house" },
        { id: "r2", property: "second" },
      ],
    });
    await pg.exec(`set app.uid='${b}'`);
    assert.equal(
      (await pg.query("select * from portfolios where owner=$1", [a])).rows
        .length,
      0,
    );
    assert.equal(
      (
        await pg.query(
          "update portfolios set revision=3 where owner=$1 returning *",
          [a],
        )
      ).rows.length,
      0,
    );
    await assert.rejects(
      insert({ ...empty(), rooms: [{ id: "r", property: "house" }] }),
      /check constraint/,
    );
    await assert.rejects(
      pg.query("insert into portfolios(owner,data) values ($1,$2)", [
        a,
        JSON.stringify(empty()),
      ]),
      /row-level security/,
    );
    await insert(empty());
    assert.equal(
      (await pg.query("select owner from portfolios")).rows[0].owner,
      b,
    );
    await pg.exec("set role anon");
    await assert.rejects(
      pg.query("select * from portfolios"),
      /permission denied/,
    );
  } finally {
    await pg.close();
  }
});
