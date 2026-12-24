"use client";
import { useState, useEffect } from "react";
import { createClient } from "@supabase/supabase-js";
import { House } from "lucide-react";
import Workspace from "./workspace";
import { empty, add, types } from "./ledger.mjs";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
  key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const cloud = url && key ? createClient(url, key) : null;
const local = !url && !key && process.env.NODE_ENV === "development";
export function Brand() {
  return (
    <strong className="brand">
      <House size={30} /> RentTracker
    </strong>
  );
}
function sample(today) {
  const db = empty();
  for (const [i, name] of [
    "Maple House",
    "Lakeview Apartments",
    "Oak Terrace",
  ].entries()) {
    db.properties.push({
      id: "p" + i,
      name,
      address: ["24 Maple Street", "18 Lake Road", "5 Oak Lane"][i],
    });
  }
  for (const [i, name] of [
    "Maya Chen",
    "James Wilson",
    "Sofia Davis",
    "Noah Kim",
    "Amelia Park",
    "Leo Nguyen",
    "",
    "",
  ].entries()) {
    const room = "r" + i,
      tenant = "t" + i,
      property = "p" + (i % 3),
      id = "a" + i;
    db.rooms.push({
      id: room,
      name: "Room " + (101 + Math.floor(i / 3)),
      property,
    });
    if (!name) continue;
    db.tenants.push({ id: tenant, name });
    const start = add(today, [-6, -2, 0, 2, 4, 6][i]),
      amount = [52000, 65000, 48000, 55000, 60000, 72000][i];
    const first = add(start, -28);
    db.agreements.push({
      id,
      room,
      tenant,
      start: first,
      end: i === 4 ? add(today, 17) : "",
      deposit: amount * 2,
      depositType: "Security",
      advance: true,
      arrangements: Object.fromEntries(types.map((t) => [t, "Shared"])),
      terms: [{ start: first, due: first, amount, frequency: "Fortnightly" }],
    });
    db.entries.push({
      id: "e" + i,
      agreement: id,
      kind: "Rent",
      amount: amount * 2,
      date: add(today, -i - 1),
      method: "Bank transfer",
      created: i,
    });
  }
  db.bills.push({
    id: "b",
    property: "p0",
    kind: "Electricity",
    start: add(today, -30),
    end: add(today, -1),
    due: add(today, 3),
    amount: 18000,
    shares: [
      { agreement: "a0", amount: 9000 },
      { agreement: "a3", amount: 9000 },
    ],
  });
  return db;
}
export default function Page() {
  const [user, setUser] = useState(),
    [mode, setMode] = useState("Sign in"),
    [msg, setMessage] = useState(""),
    [state, setState] = useState(),
    [today, setToday] = useState("");
  useEffect(() => {
    const tick = () => setToday(new Date().toLocaleDateString("sv-SE"));
    tick();
    const timer = setInterval(tick, 60000);
    if (!cloud) setUser(local ? { id: "demo" } : null);
    const sub = cloud?.auth.onAuthStateChange((event, s) => {
      if (event === "PASSWORD_RECOVERY") setMode("New password");
      setUser(s?.user || null);
    });
    return () => {
      clearInterval(timer);
      sub?.data.subscription.unsubscribe();
    };
  }, []);
  useEffect(() => {
    if (!user || !today) return;
    let alive = true;
    async function read() {
      if (local)
        return setState(
          JSON.parse(localStorage.getItem("renttracker-v1")) || {
            data: sample(today),
            revision: 0,
          },
        );
      const { data, error } = await cloud
        .from("portfolios")
        .select()
        .eq("owner", user.id)
        .maybeSingle();
      if (alive) {
        if (error) setMessage(error.message);
        else setState(data || { data: empty(), revision: 0, owner: user.id });
      }
    }
    read();
    return () => {
      alive = false;
    };
  }, [user?.id, !!today]);
  async function save(data) {
    const revision = state.revision + 1;
    if (local)
      localStorage.setItem(
        "renttracker-v1",
        JSON.stringify({ data, revision }),
      );
    else {
      const table = cloud.from("portfolios");
      const { data: row, error } = await (
        state.revision
          ? table
              .update({ data, revision })
              .eq("owner", user.id)
              .eq("revision", state.revision)
          : table.insert({ data, revision, owner: user.id })
      )
        .select("revision")
        .maybeSingle();
      if (error || !row)
        throw Error(
          error?.message || "Records changed elsewhere. Reload before saving.",
        );
    }
    setState({ data, revision, owner: user.id });
  }
  async function authenticate(e) {
    e.preventDefault();
    const { email, password } = Object.fromEntries(new FormData(e.target));
    const auth = cloud.auth;
    setMessage("Please wait…");
    const { error } = await (mode === "Sign in"
      ? auth.signInWithPassword({ email, password })
      : mode === "Register"
        ? auth.signUp({ email, password })
        : mode === "Reset password"
          ? auth.resetPasswordForEmail(email, { redirectTo: location.origin })
          : auth.updateUser({ password }));
    setMessage(
      error
        ? error.message
        : ["Register", "Reset password"].includes(mode)
          ? "Check your email for a link."
          : "",
    );
    if (!error) setMode("Sign in");
  }
  if (
    user &&
    mode !== "New password" &&
    state &&
    (local || state.owner === user.id)
  )
    return (
      <Workspace
        key={user.id}
        db={state.data}
        save={save}
        today={today}
        user={user}
        brand={<Brand />}
        settings={() => {
          setMode("New password");
          setMessage("");
        }}
        logout={async () => {
          await cloud.auth.signOut();
          setState(null);
          setMessage("");
        }}
      />
    );
  return (
    <main className="auth">
      <Brand />
      {!cloud && !local ? (
        "Configure Supabase to enable accounts."
      ) : user === undefined || (user && mode !== "New password") ? (
        msg || "Loading…"
      ) : (
        <form onSubmit={authenticate}>
          <h1>{mode}</h1>
          {mode !== "New password" && (
            <label>
              Email
              <input required name="email" type="email" />
            </label>
          )}
          {mode !== "Reset password" && (
            <label>
              Password
              <input required name="password" minLength={8} type="password" />
            </label>
          )}
          <button className="primary">{mode}</button>
          <p role="status">{msg}</p>
          {user ? (
            <button type="button" onClick={() => setMode("Sign in")}>
              Back to dashboard
            </button>
          ) : (
            ["Sign in", "Register", "Reset password"]
              .filter((x) => x !== mode)
              .map((x) => (
                <button
                  type="button"
                  key={x}
                  onClick={() => {
                    setMode(x);
                    setMessage("");
                  }}
                >
                  {x}
                </button>
              ))
          )}
        </form>
      )}
    </main>
  );
}
