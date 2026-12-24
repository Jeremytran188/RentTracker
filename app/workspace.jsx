import { useState } from "react";
import {
  LayoutDashboard,
  Building2,
  Users,
  ScrollText,
  Wallet,
  ReceiptText,
  ShieldCheck,
  ChartColumn,
  Settings,
  Plus,
  ArrowUpRight,
  ChevronRight,
  Download,
  Menu,
  X,
  CalendarDays,
} from "lucide-react";
import { empty, add, active, ledger, money, sum } from "./ledger.mjs";
import Editor from "./editor";
const nav = {
  Dashboard: LayoutDashboard,
  Properties: Building2,
  Tenants: Users,
  Agreements: ScrollText,
  Payments: Wallet,
  Bills: ReceiptText,
  Deposits: ShieldCheck,
  Reports: ChartColumn,
  Settings,
};
const actions = {
  Dashboard: "Payment",
  Properties: "Property",
  Tenants: "Tenant",
  Agreements: "Agreement",
  Payments: "Payment",
  Bills: "Bill",
  Deposits: "Deposit",
};
const date = (s) =>
  new Date(s).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
const initials = (name) =>
  name
    .split(" ")
    .slice(0, 2)
    .map((s) => s[0])
    .join("");
function download(rows) {
  const csv = rows
    .map((row) =>
      row
        .map(
          (v) =>
            '"' +
            String(v ?? "")
              .replace(/^([\s]*[=+@-])/, "'$1")
              .replaceAll('"', '""') +
            '"',
        )
        .join(","),
    )
    .join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = "transactions.csv";
  a.click();
  URL.revokeObjectURL(a.href);
}
export default function Workspace({
  db,
  save,
  today,
  user,
  brand,
  settings,
  logout,
}) {
  const [page, setPage] = useState("Dashboard"),
    [filters, setFilters] = useState({}),
    [action, setAction] = useState(null),
    [menu, setMenu] = useState(false),
    [error, setError] = useState("");
  const go = (p, f = {}) => {
    setPage(p);
    setFilters(f);
    setMenu(false);
    setError("");
    window.scrollTo(0, 0);
  };
  const open = (kind, item, defaults) => setAction({ kind, item, defaults });
  const { properties, rooms, tenants, agreements, bills } = db;
  const index = Object.fromEntries(
    Object.values(db)
      .flat()
      .map((x) => [x.id, x]),
  );
  const names = {};
  for (const p of [...properties, ...tenants]) names[p.id] = p.name;
  for (const r of rooms) names[r.id] = names[r.property] + " · " + r.name;
  for (const a of agreements)
    names[a.id] = names[a.tenant] + " · " + names[a.room];
  const horizon = [
    add(today, 365),
    filters.to || "",
    ...agreements.map((a) => a.terms.at(-1).start),
  ]
    .sort()
    .at(-1);
  const accounts = ledger(db, horizon);
  const { charges, entries, held, credits } = accounts;
  const live = rooms.filter((r) => !r.archived && !index[r.property].archived);
  const occupied = (r) =>
    agreements.find((a) => a.room === r.id && active(a, today));
  const vacant = live.filter((r) => !occupied(r));
  const leaving = agreements.filter(
    (a) => a.end >= today && a.end <= add(today, 30),
  );
  const due = charges.filter((c) => c.left && c.due <= add(today, 7));
  const overdue = due.filter((c) => c.due < today);
  const unpaid = charges.filter((c) => c.left && c.type === "Bill");
  const rents = due.filter((c) => c.type === "Rent" && c.due >= today);
  const match = (a) =>
    (!filters.property || index[a.room].property === filters.property) &&
    (!filters.room || a.room === filters.room) &&
    (!filters.tenant || a.tenant === filters.tenant) &&
    (!filters.agreement || a.id === filters.agreement);
  const inRange = (d) =>
    (!filters.from || d >= filters.from) && (!filters.to || d <= filters.to);
  const selected = agreements.filter(match);
  const filtered = charges.filter(
    (c) => match(index[c.agreement]) && inRange(c.due),
  );
  const transactions = entries.filter(
    (e) => match(index[e.agreement]) && inRange(e.date),
  );
  const payments = transactions.filter((e) =>
    ["Rent", "Bill", "Applied"].includes(e.kind),
  );
  const dep = transactions.filter((e) => !["Rent", "Bill"].includes(e.kind));
  const exportRows = () =>
    download([
      [
        "Property",
        "Room",
        "Tenant",
        "Date",
        "Amount",
        "Type",
        "Method",
        "Note",
        "Voided reason",
        "Held at",
        "Reference",
      ],
      ...(page === "Reports" ? transactions : payments).map((e) => {
        const a = index[e.agreement],
          r = index[a.room];
        return [
          names[r.property],
          r.name,
          names[a.tenant],
          e.date,
          (e.amount / 100).toFixed(2),
          e.kind,
          e.method,
          e.note,
          e.voided,
          e.heldAt,
          e.reference,
        ];
      }),
    ]);
  async function archive(table, x) {
    if (
      !x.archived &&
      agreements.some(
        (a) =>
          (table === "rooms"
            ? a.room === x.id
            : index[a.room].property === x.id) &&
          (!a.end || a.end >= today),
      )
    )
      return setError("End current and future agreements before archiving.");
    try {
      await save({
        ...db,
        [table]: db[table].map((r) =>
          r === x ? { ...x, archived: !x.archived } : r,
        ),
      });
      setError("");
    } catch (e) {
      setError(e.message);
    }
  }
  const archiveButton = (table, x) => (
    <button onClick={() => archive(table, x)}>
      {x.archived ? "Restore" : "Archive"}
    </button>
  );
  const jump = (p, f = {}, title = "View all") => (
    <button className="link" onClick={() => go(p, f)}>
      {title}
      <ChevronRight size={15} />
    </button>
  );
  const panel = (title, content, button) => (
    <article>
      <header>
        <h2>{title}</h2>
        {button}
      </header>
      {content}
    </article>
  );
  const blank = (t) => <p className="empty">{t}</p>;
  const person = (id) => {
    const a = index[id],
      n = names[a.tenant];
    return (
      <button
        className="person"
        onClick={() => go("Agreements", { agreement: id })}
      >
        <i>{initials(n)}</i>
        <span>
          {n}
          <small>{names[a.room]}</small>
        </span>
      </button>
    );
  };
  function chargeList(rows) {
    return !rows.length ? (
      blank("No charges in this period.")
    ) : (
      <div className="list">
        {rows.map((c) => {
          const status = !c.left
            ? "Paid"
            : c.due < today
              ? "Overdue"
              : c.due === today
                ? "Due today"
                : "Upcoming";
          return (
            <div className="line" key={c.id}>
              {person(c.agreement)}
              <span>
                {c.label || c.type}
                <small>{date(c.due)}</small>
              </span>
              <span className="value">
                {money(c.left)}
                <small>of {money(c.amount)}</small>
              </span>
              <span>
                <b className={status.split(" ")[0]}>{status}</b>
                {c.left > 0 && c.left < c.amount && <small>Part paid</small>}
              </span>
              {c.left ? (
                <button
                  aria-label={
                    "Record " +
                    (c.label || c.type) +
                    " payment for " +
                    names[c.agreement]
                  }
                  className="icon"
                  onClick={() =>
                    open(
                      "Payment",
                      {},
                      {
                        agreement: c.agreement,
                        kind: c.type,
                        target: c.id,
                        amount: c.left / 100,
                      },
                    )
                  }
                >
                  <ArrowUpRight size={17} />
                </button>
              ) : (
                <span />
              )}
              {page !== "Dashboard" && (
                <small className="wide">
                  Coverage · {date(c.start)} – {date(c.end)} {c.calculation}
                </small>
              )}
            </div>
          );
        })}
      </div>
    );
  }
  function history(rows) {
    return !rows.length
      ? blank("No transactions yet.")
      : rows.map((e) => (
          <div className="row" key={e.id}>
            {person(e.agreement)}
            <span>
              {e.kind} · {e.method}
              <small>{date(e.date)}</small>
            </span>
            <strong>{money(e.amount)}</strong>
            {page !== "Dashboard" && (
              <details>
                <summary>Details</summary>
                <p>
                  {e.note} {e.heldAt} {e.reference}
                </p>
                {e.allocations.map((a) => (
                  <p key={a.charge}>
                    {a.type} · {a.period} · {money(a.amount)}
                  </p>
                ))}
                {e.credit > 0 && <p>Credit {money(e.credit)}</p>}
                {e.voided ? (
                  <p>
                    Voided {e.voidDate} · {e.voided}
                  </p>
                ) : (
                  <button onClick={() => open("Void transaction", e)}>
                    Void transaction
                  </button>
                )}
              </details>
            )}
            {e.voided && <b>Voided</b>}
          </div>
        ));
  }

  const metric = (title, n, f, icon) => (
    <button className="metric" onClick={() => go("Payments", f)}>
      <span>
        {icon}
        {title}
      </span>
      <strong>{money(n)}</strong>
      <ArrowUpRight size={19} />
    </button>
  );
  const filtersBar = (
    <div className="filters">
      {Object.entries({
        property: properties,
        room: rooms,
        tenant: tenants,
        agreement: agreements,
      }).map(([k, xs]) => (
        <label key={k}>
          {k}
          <select
            value={filters[k] || ""}
            onChange={(e) => setFilters({ ...filters, [k]: e.target.value })}
          >
            <option value="">All</option>
            {xs.map((x) => (
              <option key={x.id} value={x.id}>
                {names[x.id]} {k === "agreement" ? x.start : ""}
              </option>
            ))}
          </select>
        </label>
      ))}
      {page !== "Agreements" &&
        ["from", "to"].map((k) => (
          <label key={k}>
            {k}
            <input
              type="date"
              value={filters[k] || ""}
              onChange={(e) => setFilters({ ...filters, [k]: e.target.value })}
            />
          </label>
        ))}
      <button onClick={() => setFilters({})}>Clear</button>
    </div>
  );
  const title = actions[page];
  const primary = title && (
    <button className="primary" onClick={() => open(title, {}, filters)}>
      <Plus size={18} />
      {title === "Payment"
        ? "Record payment"
        : title === "Deposit"
          ? "Deposit transaction"
          : "Add " + title.toLowerCase()}
    </button>
  );
  const dashboard = page === "Dashboard";
  return (
    <div className="shell">
      <aside className={menu ? "open" : ""}>
        {brand}
        <button className="mobile" onClick={() => setMenu(false)}>
          Close <X />
        </button>
        <nav>
          {Object.entries(nav).map(([p, Icon]) => (
            <button
              key={p}
              aria-current={page === p ? "page" : undefined}
              onClick={() => go(p)}
            >
              <Icon size={19} />
              {p}
            </button>
          ))}
        </nav>
        <button className="profile" onClick={() => go("Settings")}>
          <i>{(user.email || "Demo")[0].toUpperCase()}</i>
          <span>
            {user.email || "Demo workspace"}
            <small>{user.email ? "Landlord" : "Saved in this browser"}</small>
          </span>
        </button>
      </aside>
      <main>
        <div className="mobile">
          <button aria-label="Menu" onClick={() => setMenu(true)}>
            <Menu />
          </button>
          {brand}
        </div>
        <header className="top">
          <div>
            <h1>{page}</h1>
            <small>
              {dashboard ? (
                <>
                  <CalendarDays size={15} />
                  {new Date(today).toLocaleDateString("en-US", {
                    weekday: "long",
                    month: "long",
                    day: "numeric",
                    year: "numeric",
                    timeZone: "UTC",
                  })}
                </>
              ) : (
                "Manage your rental portfolio"
              )}
            </small>
          </div>
          {primary}
        </header>
        {error && <p role="alert">{error}</p>}
        {!properties.length &&
          dashboard &&
          panel(
            "Set up your first rental",
            <div className="row">
              Add a property, room and tenant, then create an agreement to
              generate rent charges.{jump("Properties", {}, "Get started")}
            </div>,
          )}
        {dashboard && (
          <>
            <div className="metrics">
              {metric(
                "Rent due · next 7 days",
                sum(rents, "left"),
                { from: today, to: add(today, 7), category: "Rent" },
                <CalendarDays />,
              )}
              {metric(
                "Overdue balance",
                sum(overdue, "left"),
                { to: add(today, -1), category: "Outstanding" },
                <Wallet />,
              )}
              {metric(
                "Unpaid bills",
                sum(unpaid, "left"),
                { category: "Bill" },
                <ReceiptText />,
              )}
            </div>
            <div className="columns">
              <div>
                {panel(
                  "Due and overdue",
                  chargeList(due.slice(0, 6)),
                  jump("Payments", {
                    to: add(today, 7),
                    category: "Outstanding",
                  }),
                )}
                {panel(
                  "Recent payments",
                  history(payments.filter((e) => !e.voided).slice(0, 5)),
                  jump("Payments"),
                )}
              </div>
              <div>
                {panel(
                  "Occupancy",
                  <>
                    <div className="occupancy">
                      <div
                        className="ring"
                        style={{
                          "--filled":
                            (live.length
                              ? 100 - (100 * vacant.length) / live.length
                              : 0) + "%",
                        }}
                      >
                        <strong>
                          {live.length
                            ? Math.round(
                                100 - (100 * vacant.length) / live.length,
                              )
                            : 0}
                          %
                        </strong>
                      </div>
                      <div>
                        <p>
                          Occupied{" "}
                          <strong>{live.length - vacant.length}</strong>
                        </p>
                        <p>
                          Vacant <strong>{vacant.length}</strong>
                        </p>
                      </div>
                    </div>
                    <h3>Vacant rooms</h3>
                    {vacant.length
                      ? vacant.map((r) => (
                          <button
                            className="row full"
                            key={r.id}
                            onClick={() =>
                              go("Properties", { property: r.property })
                            }
                          >
                            <Building2 size={18} />
                            {names[r.id]}
                            <ChevronRight size={16} />
                          </button>
                        ))
                      : blank("No vacant rooms")}
                  </>,
                  jump("Properties", {}, "Rooms"),
                )}
                {panel(
                  "Move-outs · 30 days",
                  leaving.length
                    ? leaving.map((a) => (
                        <div className="row" key={a.id}>
                          {person(a.id)}
                          {date(a.end)}
                        </div>
                      ))
                    : blank("No scheduled move-outs."),
                )}
              </div>
            </div>
          </>
        )}
        {page === "Properties" && (
          <>
            {filters.property && jump("Properties", {}, "All properties")}
            {!properties.length &&
              blank("Add your first property to start setting up rooms.")}
            {properties
              .filter((p) => !filters.property || p.id === filters.property)
              .map((p) => (
                <div key={p.id}>
                  {panel(
                    p.name + (p.archived ? " · Archived" : ""),
                    <>
                      <div className="row">
                        {p.address}
                        <button onClick={() => open("Property", p)}>
                          Edit
                        </button>
                        {archiveButton("properties", p)}
                      </div>
                      {rooms
                        .filter((r) => r.property === p.id)
                        .map((r) => (
                          <div key={r.id} className="row">
                            <strong>{r.name}</strong>
                            {r.archived
                              ? "Archived"
                              : occupied(r)
                                ? names[occupied(r).tenant]
                                : "Vacant"}
                            {jump("Agreements", { room: r.id }, "History")}
                            <button onClick={() => open("Room", r)}>
                              Edit
                            </button>
                            {archiveButton("rooms", r)}
                          </div>
                        ))}
                    </>,
                    !p.archived && (
                      <button
                        onClick={() => open("Room", {}, { property: p.id })}
                      >
                        + Add room
                      </button>
                    ),
                  )}
                </div>
              ))}
          </>
        )}
        {page === "Tenants" &&
          panel(
            "Contact directory",
            tenants.length
              ? tenants.map((t) => (
                  <div key={t.id} className="row">
                    <strong>{t.name}</strong>
                    {t.email} {t.phone}
                    <button onClick={() => open("Tenant", t)}>Edit</button>
                    {jump("Payments", { tenant: t.id }, "Balance & history")}
                    {jump("Agreements", { tenant: t.id }, "Agreements")}
                  </div>
                ))
              : blank("Add a tenant to create an agreement."),
          )}
        {["Agreements", "Payments", "Deposits", "Reports", "Bills"].includes(
          page,
        ) && filtersBar}
        {page === "Agreements" && (
          <>
            {!selected.length &&
              blank(
                "No matching agreements. Add a room and tenant before creating an agreement.",
              )}
            {selected.map((a) => (
              <div key={a.id}>
                {panel(
                  names[a.id],
                  <>
                    <div className="row">
                      {a.start} – {a.end || "Ongoing"} ·{" "}
                      {a.advance ? "In advance" : "In arrears"}
                      <button onClick={() => open("Change rent", a)}>
                        Change rent
                      </button>
                      <button onClick={() => open("End agreement", a)}>
                        End agreement
                      </button>
                    </div>
                    {a.terms.map((t) => (
                      <div className="row" key={t.start}>
                        From {t.start} · {money(t.amount)} {t.frequency} · First
                        due {t.due}
                      </div>
                    ))}
                    <div className="row">
                      {Object.entries(a.arrangements)
                        .map(([k, v]) => k + " · " + v)
                        .join(" / ")}
                      {jump("Deposits", { agreement: a.id }, "Deposit")}
                    </div>
                  </>,
                  jump("Payments", { agreement: a.id }, "Schedule"),
                )}
              </div>
            ))}
          </>
        )}
        {page === "Bills" && (
          <>
            {panel(
              "Shared bills",
              bills.length
                ? bills
                    .filter(
                      (b) =>
                        inRange(b.due) &&
                        b.shares.some((s) => match(index[s.agreement])),
                    )
                    .map((b) => (
                      <div key={b.id} className="row">
                        <strong>
                          {b.label || b.kind} · {names[b.property]}
                        </strong>
                        {b.start} – {b.end} · Due {b.due} · {money(b.amount)}
                      </div>
                    ))
                : blank("Add a bill to split it among participating tenants."),
            )}
            {panel(
              "Tenant shares",
              chargeList(filtered.filter((c) => c.type === "Bill")),
            )}
            {panel(
              "Bill payments",
              history(
                payments.filter(
                  (e) =>
                    e.kind === "Bill" ||
                    e.allocations.some((a) => a.type === "Bill"),
                ),
              ),
            )}
          </>
        )}
        {page === "Deposits" && (
          <>
            {panel(
              "Deposit balances",
              selected.map((a) => (
                <div className="row" key={a.id}>
                  {person(a.id)}
                  {a.depositType} · Required {money(a.deposit)}
                  <strong>Held {money(held[a.id])}</strong>
                  <button
                    onClick={() => open("Deposit", {}, { agreement: a.id })}
                  >
                    Record
                  </button>
                </div>
              )),
            )}
            {panel("Deposit history", history(dep))}
          </>
        )}
        {["Payments", "Reports"].includes(page) && (
          <>
            <p className="hint">
              Dates filter transactions by receipt date and charges by due date.
              Balances include all payments recorded to date.
            </p>
            <div className="summary">
              <span>
                Rent received{" "}
                <strong>
                  {money(
                    sum(payments.filter((e) => !e.voided && e.kind === "Rent")),
                  )}
                </strong>
              </span>
              <span>
                Rent due & overdue{" "}
                <strong>
                  {money(
                    sum(
                      filtered.filter(
                        (c) => c.type === "Rent" && c.due <= today,
                      ),
                      "left",
                    ),
                  )}
                </strong>
              </span>
              <span>
                Bills outstanding{" "}
                <strong>
                  {money(
                    sum(
                      filtered.filter((c) => c.type === "Bill"),
                      "left",
                    ),
                  )}
                </strong>
              </span>
              <span>
                Current advance credit{" "}
                <strong>
                  {money(selected.reduce((n, a) => n + credits[a.id], 0))}
                </strong>
              </span>
            </div>
            {panel(
              page === "Reports" ? "Transactions" : "Payment history",
              history(page === "Reports" ? transactions : payments),
              <button onClick={exportRows}>
                <Download size={16} />
                Export CSV
              </button>,
            )}
            {panel(
              "Charges through " + date(filters.to || horizon),
              chargeList(
                filtered.filter(
                  (c) =>
                    !filters.category ||
                    (c.left &&
                      (filters.category === "Outstanding" ||
                        c.type === filters.category)),
                ),
              ),
              <select
                aria-label="Charges"
                value={filters.category || ""}
                onChange={(e) =>
                  setFilters({ ...filters, category: e.target.value })
                }
              >
                <option value="">All charges</option>
                <option value="Outstanding">Unpaid</option>
                <option value="Rent">Unpaid rent</option>
                <option value="Bill">Unpaid bills</option>
              </select>,
            )}
          </>
        )}
        {page === "Settings" &&
          panel(
            "Account",
            user.email ? (
              <div className="row">
                {user.email}
                <button onClick={settings}>Change password</button>
                <button onClick={logout}>Sign out</button>
              </div>
            ) : (
              <div className="row">
                Demo data is stored in this browser. Use sample information
                only. Configure Supabase for private accounts.
                <button
                  onClick={() => {
                    if (confirm("Clear all local records and start empty?"))
                      save(empty());
                  }}
                >
                  Clear demo records
                </button>
              </div>
            ),
          )}
      </main>
      {action && (
        <Editor
          {...{ action, db, save, today, names, accounts, horizon }}
          close={() => setAction(null)}
        />
      )}
    </div>
  );
}
