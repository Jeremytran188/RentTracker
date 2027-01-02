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

test("guided instructions use the button labels for the selected language", () => {
  const instructions = [
    ["Select + Add room on the {{property}} card.", "+ Add room"],
    ["Enter a room name, such as Studio 1, then select Save.", "Save"],
    ["Select Save to create the unit automatically.", "Save"],
    ["Select Rent out beside {{room}} to set up the rental.", "Rent out"],
    ["Choose + Create new tenant and enter a name, such as Alex Morgan.", "+ Create new tenant"],
    ["Choose No separate bills for this example.", "No separate bills"],
    ["Open Properties", "Properties"],
    ["Notes and photos are optional. After you select Save, you’ll see where to add costs and mark the work as done.", "Save"],
    ["Select Add request to record a repair or other work for a tenant.", "Add request"],
    ["When you know the price, select Add cost and choose who pays.", "Add cost"],
    ["When the work is finished, select Mark as done. You can reopen the request later.", "Mark as done"],
    ["Check the agreement details, then select Confirm.", "Confirm"],
    ["This Google or Microsoft email isn’t verified. Sign in with your password, or select Reset password to set one.", "Reset password"],
    ["This email may be unregistered, or the password may be incorrect. New here? Select Register.", "Reset password"],
    ["This email may be unregistered, or the password may be incorrect. New here? Select Register.", "Register"],
    ["User already registered", "Reset password"],
    ["To log {{amount}} from {{name}}, select Record rent.", "Record rent"],
    ["Select Payment history to find the payment from {{name}}.", "Payment history"],
    ["Keep exploring the demo or select Exit demo to return to your portfolio. Demo changes won’t be saved.", "Exit demo"],
  ];
  for (const code of Object.keys(languages)) {
    const dict = Object.assign({}, ...Object.values(catalog(code)));
    for (const [hint, label] of instructions) {
      assert.ok(dict[hint].includes(dict[label]), code + " " + label);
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
    assert.match(money(120050), /USD/);
    assert.doesNotMatch(money(120050), /\$/);
    assert.match(money(120050, "CAD"), /CAD/);
  }
  activate("en");
  assert.equal(tr("payment", { count: 1 }), "1 payment");
  assert.equal(tr("payment", { count: 3 }), "3 payments");
  assert.equal(tr("Due in days", { count: 1 }), "Due in 1 day");
  assert.equal(tr("Due in days", { count: 3 }), "Due in 3 days");
  activate("fr");
  assert.equal(tr("day late", { count: 2 }), "2 days late");
  activate("en");
});
