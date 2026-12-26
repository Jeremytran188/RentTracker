import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { activate, chargeName, languages, loadLanguage, preference, roomName, transactionName, tr } from "../app/i18n.mjs";
import { signInError } from "../app/i18n.mjs";
import { money, schedule } from "../app/ledger.mjs";

test("sign-in distinguishes missing accounts from ambiguous credentials", () => {
  assert.match(signInError({ code: "user_not_found" }), /isn’t registered/);
  for (const error of [{ code: "invalid_credentials" }, { message: "Invalid login credentials" }])
    assert.match(signInError(error), /password.*Register/);
  assert.equal(signInError({ code: "unknown" }), "Request failed. Please try again.");
});

const catalog = code => JSON.parse(readFileSync(new URL("../app/locales/" + code + ".json", import.meta.url)));
const english = catalog("en");
const messages = Object.assign({}, ...Object.values(english));
const variables = text => (text.match(/{{[^}]+}}/g) || []).sort();

test("catalogs have identical groups, unique keys and interpolation variables", () => {
  for (const code of Object.keys(languages)) {
    const groups = catalog(code);
    assert.deepEqual(Object.keys(groups).sort(), Object.keys(english).sort());
    const seen = new Set();
    for (const [feature, group] of Object.entries(groups)) {
      assert.deepEqual(Object.keys(group).sort(), Object.keys(english[feature]).sort(), code + " " + feature);
      for (const [key, value] of Object.entries(group)) {
        assert.ok(!seen.has(key) && value.trim(), code + " " + key);
        seen.add(key);
        assert.deepEqual(variables(value), variables(messages[key]), code + " " + key);
      }
    }
  }
});

test("literal translation calls and form labels exist in English", () => {
  for (const file of readdirSync("app").filter(name => /\.(jsx|mjs)$/.test(name))) {
    const src = readFileSync("app/" + file, "utf8");
    for (const match of src.matchAll(/(?:\btr\(|\bfield\(\s*"[^"]+",\s*|\b(?:metric|blank|panel)\(\s*)"([^"]+)"(?=\s*[,\)])/g)) {
      const key = match[1];
      assert.ok(messages[key] || messages[key + "_other"], file + " " + key);
    }
  }
});

test("preferences use profile, account storage, regional browser tags, then English", () => {
  assert.equal(preference("ko", "ja", ["en"]), "ko");
  assert.equal(preference("unknown", "ja", ["vi"]), "ja");
  assert.equal(preference(null, null, ["fr", "vi-VN"]), "vi");
  assert.equal(preference(null, null, ["zh-Hans-SG"]), "zh-CN");
  assert.equal(preference(null, null, ["zh-TW", "ko-KR"]), "ko");
  assert.equal(preference(null, null, ["!!!", "de-DE"]), "en");
});

test("localization preserves amounts, dates, custom labels and variables", async () => {
  const agreement = { id: "a", terms: [{ start: "2026-01-01", due: "2026-01-01", amount: 120050, frequency: "Fortnightly" }] };
  const rows = () => schedule(agreement, "2026-02-28").map(({ start, due, amount }) => [start, due, amount]);
  const before = rows();
  for (const code of Object.keys(languages)) {
    await loadLanguage(code);
    activate(code);
    assert.equal(tr("Dashboard"), catalog(code).common.Dashboard);
    assert.equal(tr("day late", { count: 2 }).includes("2"), true);
    assert.equal(chargeName({ customLabel: true, label: "Water" }), "Water");
    assert.equal(roomName({ name: "Whole property" }), "Whole property");
    assert.equal(roomName({ name: "Whole property", wholeProperty: true }), tr("Whole property"));
    for (const type of ["Rent", "Bill"]) {
      assert.equal(transactionName({ kind: "Applied", allocations: [{ type }] }),
        tr("Deposit applied to " + type.toLowerCase()));
    }
    assert.ok(tr("Archive {{name}}?", { name: "<山田> {{name}}" }).includes("<山田> {{name}}"));
    assert.deepEqual(rows(), before);
    assert.equal(money(120050).replace(/\D/g, ""), "120050");
  }
  activate("en");
  assert.equal(tr("payment", { count: 1 }), "1 payment");
  assert.equal(tr("payment", { count: 3 }), "3 payments");
  activate("fr");
  assert.equal(tr("day late", { count: 2 }), "2 days late");
  activate("en");
});
