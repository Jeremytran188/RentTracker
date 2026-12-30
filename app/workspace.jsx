import { calendarDate as date, tr, locale, chargeName, roomName, transactionName } from "./i18n.mjs";
import { CurrencySelector, ConversionDetails, useConversion, useCurrencyPreferences } from "./currency-controls";
import { reportLines, conversionHeaders, conversionCells } from "./exchange.mjs";
import { codes, decimal, digits, scale, withCurrencies } from "./currency.mjs";
import { LanguageSelector } from "./language";
import Account from "./account";
import NotificationSettings from "./notification-settings";
import { reminderLocation } from "./notifications.mjs";
import { TourBar, PracticeInvitation } from "./tour";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  LayoutDashboard,
  Wrench,
  Banknote,
  Building2,
  Users,
  ScrollText,
  Wallet,
  ReceiptText,
  ShieldCheck,
  Settings,
  Plus,
  ArrowUp,
  ChevronRight,
  Download,
  Menu,
  X,
  CalendarDays,
  ListFilter,
  Check,
} from "lucide-react";
import { Agreements, Payments, Bills, Deposits } from "./rental-views";
import { moveInBalance, agreementStatus, matchesWindow } from "./rental-workflows.mjs";
import { empty, add, ledger, money, sum, types, tables } from "./ledger.mjs";
import { archiveWarnings, canDelete, logChange, logEdits, recover, recycle, setArchived } from "./record-lifecycle.mjs";
import { RecordDialog, RecordHistory } from "./record-controls";
import Dashboard from "./dashboard";
import Work, { WorkOverview } from "./work.jsx";
import WorkForm from "./work-form";
import { dashboardData, dayGap } from "./dashboard-data.mjs";
import { cashMovement, collectedRent, depositKinds, direction, landlordCost, signedAmount } from "./cash-flow.mjs";
import { hasAddedRequest, matchesWork, missingProvider, noInvoice, rentals, requestStatus } from "./work.mjs";
import Editor from "./editor";
import Tenants from "./tenants";
import { ButtonTip, Welcome, SetupProgress } from "./onboarding";
import Properties, { PortfolioMetrics } from "./properties";
import { occupancy, roomStatuses } from "./room-status.mjs";
import { balanceRows, currencyProperties, cutoff, outstanding, periods, previousPeriod, reportTotals, snapshot, todayBalances } from "./report-data.mjs";
import ReportCharts, { ReportSummary } from "./report-charts";
const nav = {
  Dashboard: LayoutDashboard,
  Properties: Building2,
  Tenants: Users,
  Agreements: ScrollText,
  Requests: Wrench,
  Payments: Wallet,
  Bills: ReceiptText,
  Deposits: ShieldCheck,
  Expenses: Banknote,
  Settings,
};
const actions = {
  Dashboard: "Payment",
  Properties: "Property",
  Tenants: "Tenant",
  Agreements: "Agreement",
  Requests: "Request",
  Expenses: "Expense",
  Payments: "Payment",
  Bills: "Bill",
  Deposits: "Deposit",
};
const initials = (name) =>
  name
    .split(" ")
    .slice(0, 2)
    .map((s) => s[0])
    .join("");
function tourAmount(amount, currency = "USD") {
  return (amount / scale(currency)).toLocaleString(locale(), {
    minimumFractionDigits: digits(currency),
  }) + " " + currency;
}

function describeBills(arrangements) {
  const groups = new Map();
  for (const [type, rule] of Object.entries(arrangements)) {
    if (!groups.has(rule)) groups.set(rule, []);
    groups.get(rule).push(type);
  }
  if (groups.size === 1) {
    if (groups.has("Included")) return tr("All bills included");
    if (groups.has("Shared")) return tr("All bills shared");
    return tr("No shared bills");
  }
  return Array.from(
    groups,
    ([rule, items]) => tr(rule) + " · " + items.map(item => tr(item)).join(", "),
  ).join(" / ");
}
function download(rows, filename = "transactions.csv") {
  const csv = rows
    .map((row) =>
      row
        .map(
          (v) =>
            '"' +
            String(v ?? "")
              // Quote formulas, but leave plain negative numbers so that columns can be added up.
              .replace(/^(?!-\d+(\.\d+)?$)([\s]*[=+@-])/, "'$2")
              .replaceAll('"', '""') +
            '"',
        )
        .join(","),
    )
    .join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([locale() === "en" ? csv : "\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}
function matchesLocation(a, { property, room, currency }, index) {
  return (!currency || a.currency === currency) && (!property || index[a.room].property === property) &&
    (!room || a.room === room);
}

function changeLocationFilter(filters, key, value, agreements, index) {
  const next = { ...filters, [key]: value };
  if (key === "property") delete next.room;
  if (key === "property" || key === "room") {
    delete next.currency;
    if (next.tenant && (next.property || next.room) &&
        !agreements.some(a => a.tenant === next.tenant && matchesLocation(a, next, index))) {
      delete next.tenant;
    }
  }
  if (["property", "room", "tenant"].includes(key)) delete next.agreement;
  return next;
}

const transactionTypes = {
  Rent: "Rent",
  Bill: "Bill",
  Refund: "Refund",
  Received: "Deposit received",
  Applied: "Deposit applied",
  Deducted: "Deposit deducted",
  Returned: "Deposit returned",
};

const chargeFilters = { Outstanding: "Unpaid", Rent: "Unpaid rent", Bill: "Unpaid bills" };

function Filters({ page, today, db, index, names, filters, update, guideReset, children }) {
  const [expanded, setExpanded] = useState(false);
  const { properties, rooms, tenants, agreements } = db;
  const { property, room, tenant, from, to } = filters;
  const dashboard = page === "Dashboard";
  const showPeriod = dashboard && (filters.tab === "Income" || filters.tab === "Outstanding");
  const presets = showPeriod || page === "Payments";
  const showDates = page !== "Agreements" && (!dashboard || showPeriod) &&
    (page !== "Deposits" || filters.view === "history");
  const search = page === "Agreements" || page === "Payments";
  const ranges = periods(today);
  const showCharges = page === "Payments" && filters.view !== "history";
  const quickPeriods = showCharges ? {
    Week: tr("Unpaid through") + " " + date(add(today, 7)),
    UpcomingRent: date(today) + " – " + date(add(today, 7)),
    Overdue: tr("Overdue"),
    "Due today": tr("Due today"),
    "Next 7 days": tr("Next 7 days"),
  } : {};
  const preset = filters.custom ? "Custom" : Object.keys(ranges).find(key =>
    ranges[key].from === (from || "") && ranges[key].to === (to || "")) || "Custom";
  const matchingRooms = rooms.filter(
    (r) => !property || r.property === property,
  );
  const matchingAgreements = agreements.filter((a) => matchesLocation(a, filters, index));
  const tenantIds = new Set(matchingAgreements.map((a) => a.tenant));
  const options = {
    ...(!dashboard && { Property: properties }),
    Room: matchingRooms,
    Tenant: property || room ? tenants.filter((t) => tenantIds.has(t.id)) : tenants,
    Agreement: matchingAgreements.filter((a) => !tenant || tenant === a.tenant),
  };
  const defaultPeriod = showPeriod && preset === (filters.tab === "Income" ? "This month" : "All dates");
  const description = [
    filters.currency,
    names[filters.agreement] ||
      [names[tenant], names[room] || (!dashboard && names[property])].filter(Boolean).join(" · "),
    showDates && !defaultPeriod && from && tr("From") + " " + date(from),
    showDates && !defaultPeriod && to && tr("Through") + " " + date(to),
    quickPeriods[filters.window],
    // Every quick period already covers unpaid charges only.
    showCharges && !(filters.window && filters.category === "Outstanding") && tr(chargeFilters[filters.category]),
    filters.view === "history" && tr(filters.collected ? "Rent received" : transactionTypes[filters.transactionType]),
    tr(filters.status), tr(filters.billType), tr(filters.billStatus),
    filters.provider && tr("Your payment to the provider isn’t recorded."),
    showPeriod && filters.asOf && tr("Include payments through") + " " + date(cutoff(filters, today)),
  ]
    .filter(Boolean)
    .join(" · ");
  function change(key, value) {
    const next = changeLocationFilter(filters, key, value, agreements, index);
    if (page === "Bills") delete next.bill;
    if (presets && (key === "from" || key === "to")) {
      next.custom = true;
      delete next.asOf;
    }
    if (page === "Payments" && ["from", "to"].includes(key)) delete next.window;
    update(next);
  }
  const periodPicker = presets && (
    <select aria-label={tr("Period")} value={filters.window || preset} onChange={e => {
      const key = e.target.value;
      const quick = Object.hasOwn(quickPeriods, key);
      if (key === "Custom") setExpanded(true);
      update({ ...filters, ...(quick ? ranges["All dates"] : ranges[key]),
        custom: key === "Custom", asOf: "", window: quick ? key : "" });
    }}>
      {Object.entries(quickPeriods).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      {[...Object.keys(ranges), "Custom"].map(key => <option key={key} value={key}>{tr(key)}</option>)}
    </select>
  );
  return (
    <div className="filter-bar">
      <div className={showPeriod ? "filter-toggle dashboard-tools" : "filter-toggle"}>
        <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <ListFilter size={17} /> {tr("Filters")}
        </button>
        {showPeriod && periodPicker}
        {search && <input className="rental-search" type="search" aria-label={tr("Search tenants")}
          placeholder={tr("Search tenants")} value={filters.query || ""}
          onChange={e => change("query", e.target.value)} />}
        <span>{description}</span>
        {(guideReset || description || filters.query || (showPeriod && !defaultPeriod) || (presets && filters.custom) || (filters.category && filters.view !== "history")) && (
          <button data-practice={guideReset || undefined} onClick={() => update(dashboard
            ? { tab: filters.tab, property: guideReset ? "" : property, ...(guideReset && ranges["All dates"]) }
            : { view: filters.view, tab: filters.tab })}>
            {tr("Clear filters")}
          </button>
        )}
        {children}
      </div>
      {expanded && (
        <div className="filters">
          {Object.entries(options).map(([label, xs]) => {
            const key = label.toLowerCase();
            return (
              <label key={key}>
                {tr(label)}
                <select
                  aria-label={tr(label)}
                  value={filters[key] || ""}
                  onChange={(e) => change(key, e.target.value)}
                >
                  <option value="">{tr("All")}</option>
                  {xs.map((x) => (
                    <option key={x.id} value={x.id}>
                      {key === "room" && property ? roomName(x) : names[x.id]}
                      {key === "agreement" ? " · " + date(x.start) : ""}
                    </option>
                  ))}
                </select>
              </label>
            );
          })}
          {showCharges && <label>{tr("Charges")}
            <select value={filters.category || (filters.window ? "Outstanding" : "")}
              onChange={e => update({ ...filters, category: e.target.value, window: e.target.value ? filters.window : "" })}>
              <option value="">{tr("All charges")}</option>
              {Object.entries(chargeFilters).map(([value, label]) =>
                <option key={value} value={value}>{tr(label)}</option>)}
            </select>
          </label>}
          {page === "Payments" && filters.view === "history" && <label>{tr("Transaction type")}
            <select value={filters.collected ? "collected" : filters.transactionType || ""}
              onChange={e => update({ ...filters, collected: false, transactionType: e.target.value })}>
              <option value="">{tr("All transactions")}</option>
              {filters.collected && <option value="collected">{tr("Rent received")}</option>}
              {Object.entries(transactionTypes).map(([kind, label]) =>
                <option key={kind} value={kind}>{tr(label)}</option>)}
            </select>
          </label>}
          {page === "Agreements" && <label>{tr("Agreement status")}
            <select value={filters.status || ""} onChange={e => change("status", e.target.value)}>
              <option value="">{tr("All")}</option>
              {["Active", "Upcoming", "Ending soon", "Ended", "Cancelled"].map(s => <option key={s} value={s}>{tr(s)}</option>)}
            </select>
          </label>}
          {page === "Bills" && <>
            <label>{tr("Bill type")}
              <select value={filters.billType || ""} onChange={e => change("billType", e.target.value)}>
                <option value="">{tr("All")}</option>
                {types.map(t => <option key={t} value={t}>{tr(t)}</option>)}
              </select>
            </label>
            <label>{tr("Payment status")}
              <select value={filters.billStatus || ""} onChange={e => change("billStatus", e.target.value)}>
                <option value="">{tr("All current bills")}</option>
                {["All unpaid", "Paid", "Partially paid", "Unpaid", "Overdue", "Cancelled"].map(s => <option key={s} value={s}>{tr(s)}</option>)}
              </select>
            </label>
          </>}
          {!showPeriod && periodPicker && <label className="filter-period">{tr("Period")}{periodPicker}</label>}
          {showDates && (!presets || preset === "Custom") &&
            ["From", "To"].map((label) => {
              const key = label.toLowerCase();
              return (
                <label key={key}>
                  {tr(label)}
                  <input
                    type="date"
                    value={filters[key] || ""}
                    onChange={(e) => change(key, e.target.value)}
                  />
                </label>
              );
            })}
          {showPeriod && (
            <details className="advanced-filters">
              <summary>{tr("Advanced filters")}</summary>
              <label>{tr("Include payments through")}
                <input type="date" max={today} value={cutoff(filters, today)}
                  onChange={e => update({ ...filters, asOf: e.target.value })} />
              </label>
            </details>
          )}
          {showDates && from && to && from > to && (
            <p role="alert">{tr("Choose an end date on or after the start date.")}</p>
          )}
        </div>
      )}
    </div>
  );
}

function CurrentBalances({ property, today, db, accounts, inventory, index, names, reportingCurrency, cloud }) {
  const [filters, update] = useState({ property });
  const { tenant, room, agreement } = filters;
  const selected = db.agreements.filter(a => matchesLocation(a, filters, index) &&
    (!tenant || a.tenant === tenant) && (!agreement || a.id === agreement));
  const current = todayBalances(selected, accounts, today);
  const target = !property && !room && !agreement ? reportingCurrency : "";
  const conversion = useConversion(target ? reportLines({ current, asOf: today }) : [], target, cloud);
  const totals = reportTotals("Today", conversion.data ? [target] : codes(selected), {
    current: conversion.data?.current || current,
  });
  const rooms = occupancy(inventory.filter(row =>
    (!property || row.room.property === property) && (!room || row.room.id === room) &&
    (!(tenant || agreement) || selected.some(a => a.room === row.room.id))));
  return <div className="balance-details">
    <Filters page="Dashboard" {...{ today, db, index, names, filters, update }} />
    {(tenant || agreement || room) && <p className="hint">
      {tr("Room occupancy")} · {rooms.occupied} {tr("of")} {rooms.total} {tr("rooms occupied")}
      {" · "}{rooms.vacant} {tr("vacant")} · {rooms.upcoming} {tr("upcoming")}
    </p>}
    <ConversionDetails conversion={conversion} target={target} />
    {totals.length ? <>
      <ReportSummary tab="Today" totals={totals} />
      <p className="hint">{tr("Prepaid rent covers charges due after today. Unallocated credit has not been applied to any charge.")}</p>
    </> : <p className="hint">{tr("No prepaid rent, unallocated credit or deposits held.")}</p>}
  </div>;
}

function restoreLocation(saved, workspaceId) {
  if (saved?.owner !== workspaceId) return { page: "Dashboard", filters: {} };
  if (saved.page !== "Reports") return saved;
  // Browser history can contain the old standalone Reports page after an update.
  const { tab, ...filters } = saved.filters;
  return { page: "Dashboard", filters: { ...filters,
    tab: tab === "Today" ? "Overview" : tab === "Outstanding" ? tab : "Income" } };
}

export default function Workspace({ sample, ...props }) {
  const [demo, setDemo] = useState(null);
  if (demo)
    return (
      <Portfolio
        key="preview"
        today={props.today}
        cloud={props.cloud}
        brand={props.brand}
        user={{ id: "preview-" + props.user.id }}
        db={demo}
        save={async (data) => setDemo(data)}
        exitDemo={() => setDemo(null)}
      />
    );
  return (
    <Portfolio
      key="portfolio"
      {...props}
      startDemo={() => {
        window.scrollTo(0, 0);
        setDemo(sample(props.today));
      }}
    />
  );
}

function DemoTask({ children, dismiss }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    dialog.querySelector("[tabindex='-1'], .primary").focus();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      closedby="any"
      className="demo-guide"
      aria-labelledby="task-title"
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
    >
      {children}
    </dialog>
  );
}

function Portfolio({
  startDemo,
  exitDemo,
  db: raw,
  cloud,
  save,
  today,
  user,
  brand,
  settings,
  logout,
  shared,
  access,
  returnHome,
}) {
  const db = withCurrencies(raw);
  const preferences = useCurrencyPreferences(user, cloud, exitDemo);
  const { defaultCurrency, reportingCurrency } = preferences;
  const [chartCode, setChartCode] = useState("");
  const workspaceId = shared ? user.id + "/" + shared.owner : user.id;
  const [location, setLocation] = useState(() => {
      const invitation = new URLSearchParams(window.location.search).get("invitation");
      if (!exitDemo && !shared && invitation) return { page: "Settings", filters: {} };
      if (!exitDemo && cloud) {
        const target = new URLSearchParams(window.location.search).get("reminder");
        const destination = reminderLocation(target, today);
        if (destination) return destination;
      }
      const saved = window.history.state?.rental;
      return restoreLocation(exitDemo ? null : saved, workspaceId);
    }),
    [action, setAction] = useState(null),
    [moveInView, setMoveInView] = useState(null),
    [featuredAgreement, setFeaturedAgreement] = useState(null),
    [tour, setTour] = useState(exitDemo ? { phase: "intro" } : null),
    [review, setReview] = useState(null),
    // After someone's first request, points out what to select on it next: "cost", then "done".
    [requestTip, setRequestTip] = useState(null),
    // Whether this person has opened Requests, so the menu stops pointing at it. The demo doesn't remember it.
    [foundRequests, setFoundRequests] = useState(() => {
      try { return !exitDemo && !!localStorage.getItem("renttracker-requests-found:" + user.id); } catch { return false; }
    }),
    [menu, setMenu] = useState(false),
    [notice, setNotice] = useState(""),
    [request, setRequest] = useState(null),
    [undo, setUndo] = useState(null),
    [error, setError] = useState("");
  const { page, filters: savedFilters } = location;
  const workForm = ["Request", "Expense", "Void expense", "Tenant link", "Reimbursement", "Add to inventory"].includes(action?.kind);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!exitDemo && cloud && url.searchParams.has("reminder")) {
      url.searchParams.delete("reminder");
      window.history.replaceState({ ...window.history.state, rental: { ...location, owner: workspaceId } }, "", url);
    }
  }, [cloud, exitDemo, location, workspaceId]);
  const tab = savedFilters.tab || "Overview";
  const dashboard = page === "Dashboard";
  const reporting = dashboard && (tab === "Income" || tab === "Outstanding");
  const showingOverview = dashboard && !reporting;
  // Remember financial filters across tabs without applying them to live charges or payments.
  const defaultMonth = reporting && tab === "Income" && savedFilters.from == null && savedFilters.to == null;
  const filters = showingOverview ? { property: savedFilters.property, setup: savedFilters.setup }
    : defaultMonth ? { ...savedFilters, ...periods(today)["This month"] } : savedFilters;
  const phase = tour?.phase;
  const practiceRental = review ? null : tour?.rental;
  const [sampleAgreements] = useState(() => exitDemo && new Set(db.agreements.map(a => a.id)));
  function changeTour(next) {
    setReview(null);
    setTour(next);
  }
  function endTour() {
    changeTour(null);
  }
  const exportDialog = useRef(null);
  const [savedReceipt, setSavedReceipt] = useState(null);
  const receiptRow = useRef(null);
  const asOf = cutoff(filters, today);
  const reportScope = {
    property: filters.property, room: filters.room, tenant: filters.tenant,
    agreement: filters.agreement, from: filters.from, to: filters.to,
  };
  const throughReport = { ...reportScope, to: filters.to && filters.to < asOf ? filters.to : asOf };
  const heading = useRef(null);
  const sidebar = useRef(null);
  const menuButton = useRef(null);
  useEffect(() => {
    document.title = tr(page) + " | RentTracker";
  }, [page, locale()]);
  useEffect(() => {
    heading.current.focus({ preventScroll: true });
  }, [page]);
  useEffect(() => {
    if (filters.receipt && receiptRow.current) {
      receiptRow.current.focus({ preventScroll: true });
      receiptRow.current.scrollIntoView({ block: "center" });
    }
  }, [filters.receipt]);
  useEffect(() => {
    function restore(event) {
      const saved = event.state?.rental;
      setLocation(restoreLocation(saved, workspaceId));
      setMenu(false);
      setAction(null);
      setMoveInView(null);
      setFeaturedAgreement(null);
      setRequestTip(null);
      setError("");
      setNotice("");
    }
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [workspaceId]);
  useEffect(() => {
    if (!notice) { setUndo(null); return; }
    const timer = setTimeout(() => setNotice(""), undo || notice === "Payment recorded" ? 9000 : 3500);
    return () => clearTimeout(timer);
  }, [notice, undo]);
  useEffect(() => {
    if (!menu) return;
    sidebar.current.querySelector("[aria-current]").focus();
    const desktop = window.matchMedia("(min-width: 961px)");
    const close = () => setMenu(false);
    desktop.addEventListener("change", close);
    return () => desktop.removeEventListener("change", close);
  }, [menu]);
  function navigate(p, f, replace) {
    setFeaturedAgreement(null);
    const rental = { page: p, filters: f, owner: workspaceId };
    if (replace) window.history.replaceState({ rental }, "");
    else window.history.pushState({ rental }, "");
    setLocation(rental);
  }
  const setFilters = (f) => {
    if (page === "Agreements") setMoveInView(null);
    // A tenant or cutoff change must not turn Income's default into an Outstanding filter.
    if (defaultMonth && !f.custom && f.from === filters.from && f.to === filters.to) {
      const { from, to, ...rest } = f;
      f = rest;
    }
    navigate(page, f, true);
  };
  const go = (p, f = {}) => {
    if (incomeTotal && p === "Payments" && f.view === "history" && f.collected) {
      changeTour({ ...tour, reviewed: true });
    }
    setMoveInView(null);
    setRequestTip(null);
    navigate(p, f, p === page && JSON.stringify(f) === JSON.stringify(filters));
    setMenu(false);
    setNotice("");
    setError("");
    window.scrollTo(0, 0);
    heading.current.focus({ preventScroll: true });
  };
  const open = (kind, item, defaults, guide) => {
    setNotice("");
    setError("");
    setAction({ kind, item, defaults, guide });
  };
  function dismissMenu() {
    setMenu(false);
    requestAnimationFrame(() => menuButton.current.focus());
  }
  const { properties, rooms, tenants, agreements, bills } = db;
  const index = Object.fromEntries(
    tables.flatMap(table => db[table])
      .map((x) => [x.id, x]),
  );
  const names = {};
  const nameCounts = new Map();
  for (const p of properties) nameCounts.set(p.name, (nameCounts.get(p.name) || 0) + 1);
  for (const p of properties)
    names[p.id] = nameCounts.get(p.name) > 1 && p.address ? p.name + " · " + p.address : p.name;
  for (const t of tenants) names[t.id] = t.name;
  for (const r of rooms) names[r.id] = names[r.property] + " · " + roomName(r);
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
  const reportAccounts = reporting && asOf < today
    ? snapshot(db, horizon, asOf) : accounts;
  const { charges } = accounts;
  const availableTenants = tenants.filter(t => !t.archived);
  const inventory = roomStatuses(db, today);
  const live = inventory.filter(row => row.status !== "Archived").map(row => row.room);
  const summary = occupancy(inventory);
  const match = (a) =>
    matchesLocation(a, filters, index) &&
    (!["Agreements", "Payments"].includes(page) || !filters.query ||
      names[a.tenant].toLowerCase().includes(filters.query.trim().toLowerCase())) &&
    (page !== "Agreements" || !filters.status || filters.status === agreementStatus(a, today) ||
      (filters.status === "Active" && agreementStatus(a, today) === "Ending soon")) &&
    (!filters.tenant || a.tenant === filters.tenant) &&
    (!filters.agreement || a.id === filters.agreement);
  const inRange = (d) =>
    (!filters.from || d >= filters.from) && (!filters.to || d <= filters.to);
  const selected = agreements.filter(a => match(a) && (!a.cancelled || page === "Agreements"));
  const scopedCharges = reportAccounts.charges.filter(c => match(index[c.agreement]));
  const filtered = scopedCharges.filter(c => inRange(c.due));
  const balances = reporting ? outstanding(filtered, asOf) : [];
  const transactions = reportAccounts.entries.filter(
    (e) => match(index[e.agreement]) && inRange(e.date),
  );
  const income = !reporting || tab !== "Income" ? transactions : transactions.map(e =>
    e.kind === "Bill" && noInvoice(db, index[e.target?.split(":")[0]]) ? { ...e, noInvoice: true } : e);
  // Bills shows what is owed today, so this ignores the report's dates. Older debts stay visible.
  const owed = !reporting || tab !== "Income" ? [] : outstanding(charges, today).filter(c =>
    c.type === "Bill" && match(index[c.agreement]));
  const comparison = reporting && tab === "Income" && previousPeriod(filters, asOf);
  const previous = comparison ? reportAccounts.entries.filter(e =>
    collectedRent(e) && e.date >= comparison.from && e.date <= comparison.to && match(index[e.agreement])) : [];
  const payments = transactions.filter(e => ["Rent", "Bill", "Applied", "Refund"].includes(e.kind));
  const costs = !reporting || tab !== "Income" ? [] : db.expenses.filter(e =>
    landlordCost(e) && matchesWork(e, reportScope) && inRange(e.paid) && e.paid <= asOf);
  const historyRows = filters.collected ? transactions.filter(collectedRent)
    : filters.transactionType ? transactions.filter(e => e.kind === filters.transactionType)
    : transactions;
  const dep = transactions.filter(e => depositKinds.includes(e.kind));
  const matchingBills = bills.filter(
    (b) => (!filters.bill || filters.bill === b.id) && (!filters.billType || filters.billType === b.kind) && inRange(b.due) && b.shares.some((s) => match(index[s.agreement])),
  );
  const showHistory = filters.view === "history";
  const visibleCharges = filtered.filter(c => {
    if (!matchesWindow(c, today, filters.window)) return false;
    return !filters.category || (c.left && (filters.category === "Outstanding" || c.type === filters.category));
  });
  const receipt = tour?.receipt;
  const collecting = !review && (phase === "overdue" || phase === "sample");
  const practice = collecting && charges.find(c =>
    sampleAgreements.has(c.agreement) && c.left && c.due < today && c.type === "Rent");
  const recording = practice && page === "Payments" && !showHistory &&
    visibleCharges.includes(practice);
  const onIncome = !review && phase === "reports" && dashboard && tab === "Income";
  const receiptTenant = receipt && index[receipt.agreement]?.tenant;
  const reportBlocked = onIncome && !transactions.some(e => e.id === receipt.id);
  const overdueFilters = { window: "Overdue", category: "Rent" };
  const foundReceipt = phase === "reports" && tour.reviewed && page === "Payments" && showHistory &&
    historyRows.some(e => e.id === receipt.id);
  const guidingIncome = !review && phase === "reports" && !foundReceipt;
  const available = properties.filter(p => !p.archived);
  const settingUp = !exitDemo && !agreements.length && page === "Properties" && filters.setup;
  const setupRoom = settingUp && (live.find(r => r.id === filters.room) || live.at(-1));
  const setupRental = settingUp && {
    property: setupRoom?.property || available.at(-1)?.id, room: setupRoom?.id,
  };
  const rental = practiceRental || setupRental;
  const destination = review ? null : rental ? "Properties"
    : guidingIncome || (collecting && practice && !recording) ? "Dashboard"
    : phase === "manager" ? "Settings" : null;
  const onDestination = page === destination;
  const rentalKind = rental && (
    rental.room ? "Agreement" : rental.property ? "Room" : "Property"
  );
  const rentalForm = rental && onDestination && action && !action.item?.id &&
    action.kind === rentalKind &&
    (rentalKind === "Property" || action.defaults?.property === rental.property) &&
    (rentalKind !== "Agreement" || action.defaults?.room === rental.room);
  const practiceForm = practiceRental && rentalForm;
  const practiceStep = { Property: 1, Room: 2, Agreement: rentalForm ? 4 : 3 }[rentalKind];
  const stepNumber = {
    setup: practiceStep, first: 5, sample: 5, reports: foundReceipt ? 7 : 6,
    overdue: 8, paid: 8, manager: 9, complete: 10,
  }[phase];
  const progress = stepNumber && tr("Step {{step}} of {{total}}", { step: stepNumber, total: 10 });
  const pointing = collecting && practice && !action && !menu &&
    (recording || (showingOverview && !filters.property));
  const resetOverview = collecting && practice && showingOverview && !!filters.property;
  const activeStep = !!tour && phase !== "intro" && !review;
  const highlightedReceipt = foundReceipt && !review ? receipt.id : null;
  useEffect(() => {
    if (highlightedReceipt && receiptRow.current) {
      receiptRow.current.focus({ preventScroll: true });
      receiptRow.current.scrollIntoView({ block: "center" });
    }
  }, [highlightedReceipt]);

  const scope = selected.length ? selected : properties.filter(p => !filters.property || filters.property === p.id);
  const overview = showingOverview && dashboardData(filtered, payments, selected, today);
  const target = dashboard && !filters.property && !filters.room && !filters.agreement
    ? reportingCurrency : "";
  // Without an explicit end date, do not include the ledger's one-year projection.
  const scheduled = reporting ? filtered.filter(c => c.type === "Rent" &&
    (c.due <= asOf || filters.to || filters.from > asOf)) : [];
  const lines = !target ? [] : showingOverview ? reportLines({
    receipts: overview.collected, asOf: today,
    balances: [...overview.overdueRent, ...overview.rentSoon, ...overview.bills, ...overview.laterBills],
  }) : reportLines({
    charges: scheduled,
    receipts: income, balances, expenses: costs, asOf,
  });
  const conversion = useConversion(lines, target, cloud);
  const converted = conversion.data;
  // Missing historical rates should only hide the comparison, never change the current report or CSV.
  const priorConversion = useConversion(reportLines({ receipts: previous }), converted ? target : "", cloud);
  const owedConversion = useConversion(reportLines({ balances: owed, asOf: today }), converted ? target : "", cloud);
  const dashboardValues = showingOverview && converted &&
    new Map([...converted.balances, ...converted.receipts].map(r => [r.original, r]));
  const units = converted ? [target] : codes([...scope, ...costs]);
  const reportReceipts = converted?.receipts || income;
  const reportBalances = converted?.balances || balances;
  const reportCharges = converted?.charges || scheduled;
  const reportExpenses = converted?.expenses || costs;
  const totals = reporting ? reportTotals(tab, units, {
    charges: reportCharges, receipts: reportReceipts, expenses: reportExpenses, balances: reportBalances, asOf,
    previous: converted ? priorConversion.data?.receipts : previous,
  }) : [];
  const chartCurrency = totals.find(row => row.currency === chartCode)?.currency ||
    totals[0]?.currency || units[0] || defaultCurrency;
  const chartRows = rows => rows.filter(r => r.currency === chartCurrency);
  const paymentScope = converted || units.length < 2 ? throughReport : { ...throughReport, currency: chartCurrency };
  // Without a rate the button still counts the bills. It only leaves out the amount.
  const owedRows = converted ? owedConversion.data?.balances : chartRows(owed);
  const unpaidBills = {
    count: new Set((owedRows || owed).map(c => c.billId)).size, left: owedRows && sum(owedRows, "left"),
    view: () => go("Bills", { ...paymentScope, from: "", to: today, billStatus: "All unpaid" }),
  };
  const unbacked = tab !== "Income" ? [] : [...new Set(transactions.filter(e => !e.voided && e.target).map(e => index[e.target.split(":")[0]]))]
    .filter(b => b?.shares && missingProvider(db, b));
  const wrongCurrency = onIncome && !reportBlocked && !!paymentScope.currency && paymentScope.currency !== receipt.currency;
  const incomeTotal = onIncome && !reportBlocked && !wrongCurrency && totals.find(row => row.currency === chartCurrency);
  useEffect(() => {
    if ((!activeStep && !settingUp) || action || foundReceipt || phase === "first") return;
    const target = Array.from(document.querySelectorAll(
      "[data-practice], [data-practice-room], button[data-guided]"
    )).find(el => el.getClientRects().length);
    if (target) {
      target.focus({ preventScroll: true });
      const center = !settingUp && (onIncome || pointing || rental?.property);
      target.scrollIntoView({ block: center ? "center" : "nearest" });
    } else if (!onIncome && !menu) window.scrollTo(0, 0);
  }, [activeStep, settingUp, phase, page, tab, onIncome, wrongCurrency, reportBlocked, foundReceipt, recording, menu, action, rental?.property, rental?.room, filters.property]);
  const totalsScope = converted ? [{ currency: target }] :
    properties.filter(p => !filters.property || filters.property === p.id);
  const exportButton = (rows) =>
    rows.length > 0 && (
      <button onClick={exportRows}>
        <Download size={16} /> {tr("Export CSV")}
      </button>
    );
  const exportRows = () =>
    download([
      [...[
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
        "Direction",
        "Cash movement",
        "Currency",
      ].map(label => tr(label)), ...(converted ? conversionHeaders() : [])],
      ...(reporting ? transactions : historyRows).map((e, i) => {
        const a = index[e.agreement],
          r = index[a.room];
        return [
          names[r.property],
          roomName(r),
          names[a.tenant],
          e.date,
          decimal(e.amount, e.currency),
          e.kind === "Applied" ? transactionName(e) : tr(e.kind),
          tr(e.method),
          e.note,
          e.voided,
          e.heldAt,
          e.reference,
          tr(direction(cashMovement(e))),
          decimal(cashMovement(e), e.currency),
          e.currency,
          ...(converted ? conversionCells(converted.receipts[i], "amount") : []),
        ];
      }),
    ]);
  const remove = shared ? null : {
    allowed: (table, id) => canDelete(db, table, id),
    ask: (table, row) => askRecord(table, row, true),
  };
  function askRecord(table, row, removing) {
    setNotice("");
    setError("");
    setRequest({ table, id: row.id, name: names[row.id], removing,
      detail: table === "properties" ? row.address : row.email || row.phone,
      roomCount: rooms.filter(r => r.property === row.id).length,
      warnings: removing ? [] : archiveWarnings(db, accounts, table, row.id),
    });
  }
  async function commitRecord() {
    const { table, id, name, removing } = request;
    const next = removing ? recycle(db, table, id, shared) : setArchived(db, table, id, true, today);
    await save(logChange(next, table, id, removing ? "Moved to recycle bin" : "Archived", user.id));
    if (practiceRental?.property === id) changeTour({ phase: "setup", rental: {} });
    if (practiceRental?.room === id) changeTour({ phase: "setup", rental: { property: index[id].property } });
    if (filters.property === id || filters.room === id || filters.tenant === id) setFilters({});
    setUndo({ table, id, removing });
    setNotice(tr(removing ? "Deleted {{name}}" : "{{name}} archived", { name }));
  }
  async function restoreDeleted(id) {
    const next = recover(db, id, shared);
    const { table, record } = db.trash.find(i => i.record.id === id);
    await save(logChange(next, table, id, "Restored", user.id));
    setUndo(null);
    setError("");
    setNotice(tr("{{name}} restored", { name: record.name }));
  }
  async function restoreArchived(table, row) {
    const next = setArchived(db, table, row.id, false, today);
    await save(logChange(next, table, row.id, "Restored", user.id));
    if (table === "properties" && filters.property === row.id) setFilters({});
    setUndo(null);
    setError("");
    setNotice(tr("{{name}} restored", { name: names[row.id] }));
  }
  async function setStatus(id, status) {
    const previous = db.requests.find(r => r.id === id).status;
    try {
      await save(requestStatus(db, id, status, user.id));
      const done = status === "Completed";
      setUndo(done ? { id, status: previous } : null);
      setError("");
      setNotice(done ? "Request marked as done" : "Request reopened");
    } catch (e) { setError(e.message); }
  }
  function archive(table, row) {
    if (!row.archived) return askRecord(table, row, false);
    restoreArchived(table, row).catch(e => setError(e.message));
  }
  function rentOut(room) {
    open("Agreement", {}, { property: room.property, room: room.id });
  }
  function assignTenant(tenant) {
    if (!available.length) return open("Property", {}, { assign: tenant });
    if (!live.length) return open("Room", {}, {
      assign: tenant, property: available.length === 1 ? available[0].id : "",
    });
    const properties = new Set(live.map(r => r.property));
    open("Agreement", {}, { tenant, property: properties.size === 1 ? live[0].property : "" });
  }
  // Keep the saved card in place when its payment rows are toggled.
  const featured = featuredAgreement && index[featuredAgreement];
  const expectedCharge = !review && phase === "first"
    ? moveInBalance(index[tour.agreement], accounts).rent
    : practice;
  const guidingFirst = !review && phase === "first" && moveInView?.id === tour.agreement && expectedCharge?.left > 0;
  const firstPaymentButton = useRef(null);
  useEffect(() => {
    if (!guidingFirst || action || menu) return;
    firstPaymentButton.current?.focus({ preventScroll: true });
    firstPaymentButton.current?.scrollIntoView({ block: "center" });
  }, [guidingFirst, action, menu]);
  const firstRentGuide = guidingFirst && {
    progress, button: firstPaymentButton,
    hint: tr("To log {{amount}} from {{name}}, select Record rent.", {
      amount: tourAmount(expectedCharge.left, expectedCharge.currency),
      name: names[index[tour.agreement].tenant],
    }),
  };
  const jump = (p, f = {}, title = "View all", hintId) => (
    <button className="link" data-practice={hintId && "true"} aria-describedby={hintId} onClick={() => go(p, f)}>
      {tr(title)}
      <ChevronRight size={15} />
    </button>
  );
  const panel = (title, content, button) => (
    <article>
      <header>
        <h2>{tr(title)}</h2>
        {button}
      </header>
      {content}
    </article>
  );
  const blank = (t) => <p className="empty">{tr(t)}</p>;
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
  function chargeList(rows, asAt = today) {
    return !rows.length ? (
      blank("No charges in this period.")
    ) : (
      <div className="list">
        {rows.map((row) => {
          const c = row.original || row;
          const status = !c.left
            ? "Paid"
            : c.due < asAt
              ? "Overdue"
              : c.due === asAt
                ? "Due today"
                : "Upcoming";
          let statusLabel = tr(status);
          if (status === "Upcoming") statusLabel = tr("Due in days", { count: dayGap(asAt, c.due) });
          else if (status === "Overdue" && (dashboard || page === "Payments")) {
            statusLabel = tr("day late", { count: dayGap(c.due, asAt) });
          } else if (asAt < today && status === "Due today") statusLabel = tr("Due");
          return (
            <div className={page === "Bills" ? "line bill-share" : "line"} key={c.id}>
              {person(c.agreement)}
              {page !== "Bills" && <span>
                {chargeName(c)}
                <small>{date(c.due)}</small>
              </span>}
              <span className="value">
                {money(c.left || c.amount, c.currency)}
                {row.currency !== c.currency && <small>{money(row.left, row.currency)}</small>}
                {c.left > 0 && c.left < c.amount && (
                  <small>{dashboard ? tr("of") + " " + money(c.amount, c.currency) : <>{tr("Remaining")}<br />{tr("Paid")} {money(c.amount - c.left, c.currency)} {tr("of")} {money(c.amount, c.currency)}</>}</small>
                )}
              </span>
              <span>
                <b className={status.split(" ")[0]}>{statusLabel}</b>
                {c.left > 0 && c.left < c.amount && <small className="part-paid">{tr("Part paid")}</small>}
              </span>
              {c.left && asAt === today ? (
                <button
                  aria-label={
                    tr("Record {{type}} payment for {{name}} due {{date}}", { type: chargeName(c), name: names[c.agreement], date: date(c.due) })
                  }
                  className="icon"
                  data-guided={pointing && recording && c === practice ? "true" : undefined}
                  onClick={() =>
                    open(
                      "Payment",
                      {},
                      {
                        agreement: c.agreement,
                        kind: c.type,
                        target: c.id,
                        amount: c.left / scale(c.currency),
                      },
                    )
                  }
                >
                  {tr("Record")}
                  {pointing && recording && c === practice && (
                    <em className="task-pointer" aria-hidden="true">
                      {tr("Record payment here")} <ArrowUp size={20} strokeWidth={3} />
                    </em>
                  )}
                </button>
              ) : (
                <span />
              )}
              {page !== "Dashboard" && page !== "Bills" && (
                <small className="wide">
                  {tr("Coverage ·")} {date(c.start)} – {date(c.end)} {c.calculation}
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
      ? blank(
          filters.from || filters.to
            ? "No transactions in this period."
            : "No transactions yet.",
        )
      : rows.map((e) => (
          <div
            className={
              page === "Dashboard" ? "row recent-payment" : "row history-row"
            }
            key={e.id}
            data-guided={e.id === highlightedReceipt ? "true" : undefined}
            ref={e.id === (highlightedReceipt || filters.receipt) ? receiptRow : undefined}
            tabIndex={e.id === highlightedReceipt || e.id === filters.receipt ? -1 : undefined}
          >
            {person(e.agreement)}
            <span>
              {page === "Payments" && e.kind !== "Applied" ? tr(transactionTypes[e.kind]) : transactionName(e)}
              {e.method && " · " + tr(e.method)}
              <small>{date(e.date)}</small>
            </span>
            <strong>
              {money(signedAmount(e), e.currency)}
              {e.voided && <b>{tr("Voided")}</b>}
            </strong>
            {page !== "Dashboard" && (
              <details open={e.id === filters.receipt || undefined}>
                <summary>{tr("Details")}</summary>
                <p>
                  {e.note} {e.heldAt} {e.reference}
                </p>
                {e.allocations.map((a) => (
                  <p key={a.charge}>
                    {tr(a.type)} · {date(a.period)} · {money(a.amount, e.currency)}
                  </p>
                ))}
                {e.fx && <p>{tr("Exchange rate")} · {e.fx.actual != null
                  ? tr("Actual amount") + " · " + money(e.fx.actual, e.fx.currency)
                  : "1 " + e.currency + " = " + e.fx.rate + " " + e.fx.currency}</p>}
                {e.credit > 0 && <p>{tr("Credit")} {money(e.credit, e.currency)}</p>}
                {e.voided ? (
                  <p>
                    {tr("Voided")} {date(e.voidDate)} · {e.voided}
                  </p>
                ) : (
                  <>
                    <button onClick={() => open("Edit conversion", e)}>{tr("Edit conversion")}</button>
                    <button onClick={() => open("Void transaction", e)}>{tr("Void transaction")}</button>
                  </>
                )}
              </details>
            )}
            {e.id === highlightedReceipt && (
              <div className="receipt-step">
                <strong>{progress} · {tr("Your recorded payment")}</strong>
                <button className="primary" onClick={() => {
                  if (tour.sample) changeTour({ phase: "paid", receipt });
                  else startOverdueTask();
                }}>{tr("Continue")} <ChevronRight size={16} /></button>
              </div>
            )}
          </div>
        ));
  }

  const welcome =
    dashboard && !filters.setup && !properties.length && !tenants.length &&
    !agreements.length;
  function startRentalTask() {
    changeTour({ phase: "setup", rental: {} });
    go("Dashboard");
  }
  function startOverdueTask(skipSetup = false) {
    changeTour({ phase: skipSetup ? "sample" : "overdue" });
    go("Dashboard");
  }
  const needsSetup =
    !agreements.length &&
    [
      "Dashboard",
      "Payments",
      "Agreements",
      "Bills",
      "Deposits",
    ].includes(page);
  const steps = ["Property", "Room", "Rent out"];
  const pendingMoveIn = !exitDemo && agreements.length === 1 && !agreements[0].cancelled &&
    agreementStatus(agreements[0], today) !== "Ended" &&
    moveInBalance(agreements[0], accounts).total > 0;
  const emptySections = {
    Agreements: "An agreement connects a tenant to a room and sets the rent and dates.",
    Payments: "Your first agreement creates a rent schedule. Record payments here as you receive them.",
    Bills: "Choose shared utilities in an agreement to split bills between tenants here.",
    Deposits: "Set a deposit in an agreement to track how much you hold and what to return.",
  };
  const step = !available.length ? 0 : !live.length ? 1 : 2;
  const setupCard = settingUp || (dashboard && needsSetup && !welcome);
  const firstProperty = settingUp && step === 0;
  const setupForm = settingUp && action?.kind === rentalKind && !action.item?.id;
  const moveInForm = pendingMoveIn && page === "Agreements" &&
    ["Payment", "Deposit", "Record both payments"].includes(action?.kind);
  const title = needsSetup ? steps[step] : actions[page];
  const openDestination = () => tr("Open {{page}} in the navigation menu.", { page: tr(destination) });
  const practiceText = rental && (!onDestination
    ? openDestination()
    : rental.room
      ? tr("Select Rent out beside {{room}} to set up the rental.", { room: names[rental.room] })
      : rental.property
        ? tr("Select + Add room on the {{property}} card.", { property: names[rental.property] })
        : tr("Select {{action}}.", { action: tr("Add property") }));
  const practiceHint = practiceForm && {
    Property: tr("Try Sunrise House at 12 Oak Street. Choose Multiple rooms, then select Save."),
    Room: tr("Enter a room name, such as Studio 1, then select Save."),
    Agreement: tr("Choose + Create new tenant and enter a name, such as Alex Morgan."),
  }[rentalKind];

  function skipStep() {
    setAction(null);
    if (stepNumber === 1 && available.length) {
      changeTour({ phase: "setup", rental: { property: available[0].id } });
      go("Properties");
    } else if (stepNumber === 2 && inventory.some(row => row.status === "Vacant")) {
      const vacant = inventory.filter(row => row.status === "Vacant");
      const { room } = vacant.find(row => row.room.property === rental.property) || vacant[0];
      changeTour({ phase: "setup", rental: { property: room.property, room: room.id } });
      go("Properties");
    } else if (stepNumber === 3 && index[rental.room]) {
      go("Properties");
      rentOut(index[rental.room]);
    } else if (stepNumber < 5) {
      startOverdueTask(true);
    } else if (stepNumber === 5) {
      const sample = accounts.entries.find(e => collectedRent(e) && sampleAgreements.has(e.agreement));
      if (!sample) return startOverdueTask();
      setChartCode(sample.currency);
      changeTour({ phase: "reports", receipt: sample, example: true });
      go("Dashboard");
    } else if (stepNumber === 6) {
      changeTour({ ...tour, reviewed: true });
      go("Payments", { view: "history", collected: true });
    } else if (stepNumber === 7 && !tour.sample) {
      startOverdueTask();
    } else if (stepNumber === 9) {
      changeTour({ phase: "complete" });
    } else changeTour({ phase: "manager" });
  }
  function start() {
    if (page === "Requests" || page === "Expenses") {
      if (!properties.length) return open("Property", {});
      return open(title, {}, filters);
    }
    if (needsSetup && step > 0) return go("Properties", { setup: true });
    const defaults = {};
    if (["Room", "Agreement", "Bill"].includes(title)) {
      const property = index[filters.room]?.property || filters.property;
      defaults.property =
        available.find((p) => p.id === property)?.id ||
        (available.length === 1 ? available[0].id : "");
    }
    if (title === "Agreement") {
      defaults.room = live.find((r) => r.id === filters.room)?.id || "";
      defaults.tenant =
        availableTenants.find(t => t.id === filters.tenant)?.id ||
        (availableTenants.length === 1 ? availableTenants[0].id : "");
    }
    if (title === "Payment" || title === "Deposit") {
      if (dashboard && filters.property) defaults.property = filters.property;
      defaults.agreement = selected.length === 1 ? selected[0].id : "";
      if (title === "Payment" && !showHistory && filters.category === "Bill")
        defaults.kind = "Bill";
    }
    open(title, {}, defaults, needsSetup);
  }
  // An empty list of requests says little about how to start, so point at the button.
  const renting = rentals(db, today).length > 0;
  const firstRequest = page === "Requests" && !tour && !db.requests.length && renting;
  // Setting up the first rental comes first, so its own highlights are the only ones until it's finished.
  const findRequests = renting && page !== "Requests" && !foundRequests && !tour && !pendingMoveIn && !hasAddedRequest(db, user.id);
  // On a phone the message takes up space, so it leaves the pages people work in alone.
  const openMenuTip = findRequests && dashboard;
  useEffect(() => {
    if (page !== "Requests" || !renting || foundRequests) return;
    setFoundRequests(true);
    if (!exitDemo) try { localStorage.setItem("renttracker-requests-found:" + user.id, "1"); } catch { /* private browser */ }
  }, [page, renting, foundRequests, exitDemo, user.id]);
  useEffect(() => {
    if (!requestTip || action || menu) return;
    const button = document.querySelector("article [data-tip]");
    button?.focus({ preventScroll: true });
    button?.scrollIntoView({ block: "center" });
  }, [requestTip, action, menu]);
  const primary = needsSetup && step > 0 ? (
    <button className="primary" onClick={start}>{tr("Open Properties")} <ChevronRight size={16} /></button>
  ) : title && (
    <button className="primary" data-practice={onDestination && title === rentalKind || undefined}
      data-tip={firstRequest || undefined} aria-describedby={firstRequest ? "request-tip" : undefined} onClick={start}>
      <Plus size={18} />
      {title === "Payment"
        ? tr("Record payment")
        : title === "Deposit"
          ? tr("Deposit transaction")
          : tr("Add " + title.toLowerCase())}
    </button>
  );
  const currencyControl = dashboard && !filters.property && !filters.room && !filters.agreement &&
    <div className="fx-options"><CurrencySelector preferences={preferences} /></div>;
  return (
    <div className="shell">
      {menu && <div className="scrim" onClick={dismissMenu} />}
      <aside
        ref={sidebar}
        className={menu ? "open" : ""}
        onKeyDown={(e) => {
          if (e.key === "Escape") dismissMenu();
        }}
      >
        {brand}
        <button className="mobile" onClick={dismissMenu}>
          {tr("Close")} <X />
        </button>
        <nav>
          {Object.entries(nav).map(([p, Icon]) => <Fragment key={p}>
            <button
              data-practice={p === destination && !onDestination || undefined}
              data-tip={findRequests && p === "Requests" || undefined}
              aria-describedby={findRequests && p === "Requests" ? "menu-tip" : undefined}
              aria-current={page === p ? "page" : undefined}
              onClick={() =>
                go(
                  p,
                  p === "Payments"
                    ? { window: "Week" }
                    : {},
                )
              }
            >
              <Icon size={19} />
              {tr(p)}
            </button>
            {findRequests && p === "Requests" && <ButtonTip id="menu-tip">{tr("Track repairs and other work here.")}</ButtonTip>}
          </Fragment>)}
        </nav>
        {page !== "Settings" && <LanguageSelector />}
        <button className="profile" onClick={() => go("Settings")}>
          <i>{(user.email || "Demo")[0].toUpperCase()}</i>
          <span>
            {user.email || (exitDemo ? tr("Demo workspace") : tr("Local workspace"))}
            <small>{shared ? tr("Property manager") : user.email ? tr("Landlord") : exitDemo ? tr("Temporary preview") : tr("Saved in this browser")}</small>
          </span>
        </button>
      </aside>
      <main inert={menu}>
        <div className="mobile">
          <button
            ref={menuButton}
            data-practice={destination && !onDestination || undefined}
            data-tip={openMenuTip || undefined}
            aria-describedby={openMenuTip ? "open-menu-tip" : undefined}
            aria-label={tr("Menu")}
            aria-expanded={menu}
            onClick={() => setMenu(true)}
          >
            <Menu />
          </button>
          {brand}
        </div>
        {openMenuTip && <ButtonTip id="open-menu-tip">{tr("Open {{page}} in the navigation menu.", { page: tr("Requests") })} {tr("Track repairs and other work here.")}</ButtonTip>}
        {shared && (
          <div className="row notice shared-banner">
            <strong>{tr("Managing {{email}}’s portfolio", { email: shared.owner_email })}</strong>
            <button onClick={returnHome}>{tr("Return to my portfolio")}</button>
          </div>
        )}
        {exitDemo && (
          <div className="demo-banner">
            <div className={!tour ? "demo-controls compact" : "demo-controls"}>
              <span><strong data-unsaved={tr("Unsaved")}>{tr("Demo mode")}</strong><span className="demo-warning"> {tr("· Changes disappear on exit or refresh.")}</span></span>
              {practiceRental && (
                <button onClick={() => startOverdueTask(true)}>{tr("Skip to sample payment")}</button>
              )}

              {!tour && (
                <button onClick={() => changeTour({ phase: "intro" })}>{tr("Guided demo")}</button>
              )}
              <button onClick={exitDemo}>{tr("Exit demo")}</button>
            </div>

            {phase === "intro" && (
              <DemoTask key="intro" dismiss={endTour}>
                <header>
                  <small>{tr("Guided demo")}</small>
                  <button onClick={endTour}>{tr("End tour")} <X size={16} /></button>
                </header>
                <div>
                  <h2 id="task-title">{tr("Add a property and a tenant")}</h2>
                  <p>{tr("Set up a rental, record the first rent payment and check Income. Then collect overdue rent on a sample rental and learn how to invite a manager.")}</p>
                  <p>{tr("Use made-up details. Your changes disappear when you exit or refresh.")}</p>
                </div>
                <button className="primary" onClick={startRentalTask}>{tr("Start rental setup")} <ChevronRight size={16} /></button>
              </DemoTask>
            )}
          </div>
        )}
        {exitDemo && (activeStep || review) && (
          <TourBar step={stepNumber} review={review} setReview={setReview}
            skip={phase !== "complete" && phase !== "paid" && !(collecting && !practice) ? skipStep : null} end={endTour}>
            {practiceRental && (
              <div className="practice-instructions" role="status">
                <p>{practiceText}</p>
              </div>
            )}
            {phase === "first" && !guidingFirst && (
              <div className="practice-instructions" role="status">
                {moveInView?.id !== tour.agreement ? (
                  <button className="primary" onClick={() => {
                    go("Agreements");
                    setMoveInView({ id: tour.agreement });
                  }}>{tr("View agreement")} · {names[tour.agreement]}</button>
                ) : (
                  <>
                    <p>{tr("There’s no first rent payment to record. Practice with a sample tenant instead.")}</p>
                    <button className="primary" onClick={() => startOverdueTask(true)}>{tr("Skip to sample payment")}</button>
                  </>
                )}
              </div>
            )}
            {guidingIncome && !incomeTotal && (
              <div className="practice-instructions" role="status">
                {reportBlocked ? (
                  <p>{tr("Filters are hiding this payment.")} {tr("Select {{action}}.", { action: tr("Clear filters") })}</p>
                ) : <p>{!dashboard ? openDestination()
                  : wrongCurrency ? tr("Select {{action}}.", { action: receipt.currency })
                  : tour.example ? tr("Select {{action}}.", { action: tr("Income & expenses") })
                  : tr("You recorded {{amount}} in rent. Open Income to find this payment among all your rentals.", { amount: tourAmount(receipt.amount, receipt.currency) })}</p>}
              </div>
            )}
            {collecting && (
              <div className="tour-note" role="status">
                {!practice ? <>
                    {tr("No sample rent is overdue. Continue to manager access.")}
                    <button className="primary" onClick={() => changeTour({ phase: "manager" })}>{tr("Continue")}</button>
                  </>
                  : recording ? tr("Select Record beside {{name}} for the {{amount}} rent due {{date}}.", {
                    name: names[practice.agreement], amount: money(practice.left, practice.currency), date: date(practice.due),
                  })
                  : !dashboard ? openDestination()
                  : !showingOverview ? tr("Select {{action}}.", { action: tr("Overview") })
                  : resetOverview ? tr("Select {{action}}.", { action: tr("All properties") })
                  : <>{tr("Now practice with {{name}}, a sample tenant who has overdue rent.", { name: names[index[practice.agreement].tenant] })} {tr("Select Overdue rent to see which payments are late.")}</>}
              </div>
            )}
            {phase === "paid" && (
              <div className="tour-note" role="status">
                <strong>{tr("Payment recorded")}</strong>
                <p>{tr("You recorded {{amount}} from {{name}}. Next, learn how to invite a manager.", {
                  amount: money(receipt.amount, receipt.currency), name: names[receiptTenant],
                })}</p>
                <button className="primary" onClick={() => changeTour({ phase: "manager" })}>{tr("Continue")}</button>
              </div>
            )}
            {phase === "manager" && <p className="tour-note" role="status">
              <strong>{tr("How to add a manager")} · {tr("Optional")}</strong>{" "}
              {onDestination ? tr("Practice only. No email will be sent or access granted.") : openDestination()}
            </p>}
            {phase === "complete" && <div className="tour-note" role="status">
              <strong>{tr("Tour complete")}</strong>
              {tour.invited && <p>{tr("Practice complete. No email was sent.")}</p>}
              <p>{tr("Keep exploring the demo or select Exit demo to return to your portfolio. Demo changes won’t be saved.")}</p>
              <button className="primary" onClick={endTour}>{tr("Finish tour")} <Check size={16} /></button>
            </div>}
          </TourBar>
        )}
        <header className="top">
          <div>
            <h1 ref={heading} tabIndex={-1}>
              {tr(page)}
            </h1>
            {showingOverview && (
              <small>
                <CalendarDays size={15} />
                {new Date(today).toLocaleDateString(locale(), {
                  weekday: "long",
                  month: "long",
                  day: "numeric",
                  year: "numeric",
                  timeZone: "UTC",
                })}
              </small>
            )}
          </div>
          {dashboard && !needsSetup && (
            <select className="dashboard-property" aria-label={tr("Property")} value={filters.property || ""}
              data-practice={resetOverview || undefined}
              onChange={e => setFilters(changeLocationFilter(savedFilters, "property", e.target.value, agreements, index))}>
              <option value="">{tr("All properties")} ({properties.length})</option>
              {properties.map(p => <option key={p.id} value={p.id}>{names[p.id]}{p.archived ? " " + tr("(archived)") : ""}</option>)}
            </select>
          )}
          {!needsSetup && !firstProperty && (!dashboard || (showingOverview && selected.length > 0)) &&
            (properties.length > 0 || !["Requests", "Expenses"].includes(page)) &&
            (page !== "Requests" || renting) && primary}
          {!needsSetup && reporting && (
            <button className="primary" disabled={conversion.loading} onClick={() => exportDialog.current.showModal()}>
              <Download size={16} /> {tr("Export CSV")}
            </button>
          )}
        </header>
        {firstRequest && <ButtonTip id="request-tip">{tr("Select Add request to record a repair or other work for a tenant.")}</ButtonTip>}
        {error && <p role="alert">{tr(error)}</p>}
        {cloud && !exitDemo && <NotificationSettings
          cloud={cloud} user={user} shared={shared} settings={page === "Settings"}
          suggest={agreements.length > 0 && (showingOverview || !!featuredAgreement)}
          badge={charges.filter(c => c.left > 0 && c.due < today).length}
        />}
        {notice && (
          <div role="status" className="toast">
            <Check size={18} />
            {tr(notice)}
            {undo && <button onClick={async () => {
              try {
                if (undo.status) await setStatus(undo.id, undo.status);
                else if (undo.removing) await restoreDeleted(undo.id);
                else await restoreArchived(undo.table, index[undo.id]);
              } catch (e) { setError(e.message); }
            }}>{tr("Undo")}</button>}
            {notice === "Payment recorded" && savedReceipt && (
              <button onClick={() => {
                const { id, agreement, date } = savedReceipt;
                go("Payments", { view: "history", agreement, from: date, to: date, receipt: id });
              }}>{tr("View receipt")}</button>
            )}
          </div>
        )}
        {welcome && <Welcome go={go} startDemo={startDemo} />}
        {setupCard && <>
          <SetupProgress step={step} hint={settingUp && step > 0 && practiceText}
            resume={properties.length > 0 || tenants.length > 0}
            archived={step === 0 ? properties : []} restore={property => archive("properties", property)}>
            {(!settingUp || step === 0) && primary}
          </SetupProgress>
          {dashboard && available.length > 0 && <PortfolioMetrics properties={properties} summary={summary} />}
        </>}
        {needsSetup && !dashboard && (
          <article className="setup">
            <p>{tr(emptySections[page])}</p>
            {primary}
          </article>
        )}
        {pendingMoveIn && showingOverview && !filters.property && <SetupProgress step={3} resume>
          <button className="primary" onClick={() => {
            go("Agreements");
            setMoveInView({ id: agreements[0].id });
          }}>{tr("Move-in payments")} <ChevronRight size={16} /></button>
        </SetupProgress>}
        {dashboard && !needsSetup && (
          <div className="switcher dashboard-tabs" role="group" aria-label={tr("Dashboard view")}>
            {["Overview", "Income", "Outstanding"].map(name =>
              <button key={name} aria-pressed={tab === name}
                data-practice={(guidingIncome && !onIncome && name === "Income") ||
                  (collecting && !showingOverview && name === "Overview") || undefined}
                onClick={() => setFilters({ ...savedFilters, tab: name })}>{tr(name === "Income" ? "Income & expenses" : name)}
              </button>)}
          </div>
        )}
        {dashboard && !needsSetup && <>
          {reporting ? (
            <Filters {...{ page, today, db, index, names, filters }} update={setFilters} guideReset={reportBlocked}>
              {currencyControl}
            </Filters>
          ) : currencyControl && <div className="dashboard-tools">{currencyControl}</div>}
          <ConversionDetails conversion={conversion} target={target} />
        </>}
        {showingOverview && <WorkOverview {...{ db, charges, today, go }} property={filters.property} />}
        {["Requests", "Expenses"].includes(page) && <Work {...{ page, db, charges, names, filters, setFilters, open, go, today, download }} actor={user.id}
          tip={requestTip} setTip={setRequestTip}
          setStatus={setStatus} change={data => save(data).then(() => setNotice("Saved")).catch(e => setError(e.message))} />}
        {showingOverview && !needsSetup && (
          <Dashboard data={overview} conversion={dashboardValues} scope={totalsScope} key={filters.property || "all"} property={filters.property}
            currentBalances={<CurrentBalances property={filters.property}
              {...{ today, db, accounts, inventory, index, names, reportingCurrency, cloud }} />}
            {...{ today, inventory, names, pointing, overdueFilters,
              go, jump, panel, blank, person, date, chargeList, history, rentOut }} />
        )}
        {page === "Properties" && !firstProperty && (
          <Properties practiceProperty={rentalKind === "Room" ? rental.property : null}
            practiceRoom={rental?.room}
            remove={remove}
            {...{ properties, inventory, summary, names, filters, setFilters, settingUp,
            open, go, archive, rentOut, date, today }} />
        )}
        {page === "Tenants" && (
          <Tenants {...{ db, accounts, names, today, filters, setFilters, open, go, archive, remove, date, live, assignTenant }} />
        )}
        {!needsSetup &&
          ["Agreements", "Payments", "Deposits", "Bills"].includes(page) && (
            <Filters
              key={page}
              {...{ page, today, db, index, names, filters }}
              update={setFilters}
            />
          )}
        {page === "Agreements" && !needsSetup && <Agreements
          requests={db.requests} go={go} canShare={!!cloud && !exitDemo}
          pendingMoveIn={pendingMoveIn}
          selected={featured ? [featured, ...selected.filter(a => a !== featured)] : selected}
          usdOnly={properties.every(p => p.currency === "USD")}
          {...{ accounts, today, names, index, date, open, jump, describeBills, blank, moveInView, setMoveInView, firstRentGuide }} />}
        {page === "Bills" && !needsSetup && <Bills
          {...{ db, accounts, filtered, matchingBills, today, names, date, filters, open, go, history, chargeList, blank }}
          skipProvider={bill => {
            const data = { ...db, bills: bills.map(b => b.id === bill.id ? { ...bill, provider: "none" } : b) };
            save(logEdits(db, data, user.id)).then(() => setNotice("Saved")).catch(e => setError(e.message));
          }} />}
        {page === "Deposits" && !needsSetup && <Deposits update={setFilters}
          {...{ selected, accounts, today, person, open, history, dep, blank, panel, filters }} />}
        {page === "Payments" && !needsSetup && <Payments update={setFilters}
          {...{ open, filters, today, scopedCharges, visibleCharges, selected, accounts, historyRows, history, exportButton, panel, chargeList }} />}
        {reporting && !needsSetup && (
          <>
            <dialog ref={exportDialog} closedby="any" aria-label={tr("Export CSV")}>
              <header>
                <h2>{tr("Export CSV")}</h2>
                <button aria-label={tr("Close export")} onClick={() => exportDialog.current.close()}><X /></button>
              </header>
              <p className="hint">{tr("Matching records through")} {date(asOf)}{tr(". Transactions include voided entries and their reasons.")}</p>
              <div className="report-exports">
                <button disabled={!transactions.length} onClick={() => {
                  exportRows();
                  exportDialog.current.close();
                }}>{tr("Transactions (")}{transactions.length})</button>
                <button disabled={!balances.length} onClick={() => {
                  download(balanceRows(balances, index, asOf, converted?.balances), "outstanding-balances.csv");
                  exportDialog.current.close();
                }}>{tr("Outstanding balances (")}{balances.length})</button>
              </div>
            </dialog>
            <ReportCharts key={JSON.stringify(filters)} currency={chartCurrency}
                viewUnpaid={tenant => go("Payments", { ...paymentScope, tenant, category: "Outstanding" })}
                {...{ filters, today, index, tab, asOf, names, date, comparison, chargeList }}
                sources={currencyProperties([...scope, ...costs], chartCurrency, index, names)}
                totals={totals} onSelect={setChartCode} guideCurrency={wrongCurrency && receipt.currency}
                hint={incomeTotal && (
                  <div className="practice-instructions receipt-step" id="income-hint" role="status">
                    <div>
                      <strong>{progress} · {tr("Income & expenses")}</strong>
                      <p>{tour.example ? tr("Rent received") + " · " + money(incomeTotal.received, chartCurrency)
                        : tr("Rent received is {{total}}, including the {{amount}} you just recorded.", {
                        total: money(incomeTotal.received, chartCurrency), amount: money(receipt.amount, receipt.currency),
                      })}</p>
                      <p>{tr("Select Payment history to find the payment from {{name}}.", { name: names[receiptTenant] })}</p>
                    </div>
                  </div>
                )}
                comparable={!converted || !!priorConversion.data} unpaidBills={unpaidBills}
                unpaidRent={jump("Dashboard", { ...filters, tab: "Outstanding" }, "View unpaid")}
                history={tab === "Income" && jump("Payments", { ...paymentScope, view: "history", collected: true }, "Payment history", incomeTotal ? "income-hint" : undefined)}
                expenseList={tab === "Income" && chartRows(reportExpenses).length > 0 && jump("Expenses", { ...paymentScope, status: "Paid by landlord" }, "View expenses")}
                notices={[
                  unbacked.length > 0 && <>{tr("bill without provider", { count: unbacked.length })}{" "}
                    {jump("Bills", { property: filters.property, provider: "missing" }, "Review bills")}</>,
                  (filters.room || filters.tenant || filters.agreement) &&
                    tr("Only expenses linked to this room, tenant or agreement are included. Building-wide expenses are not."),
                ].filter(Boolean)}
                expenses={chartRows(reportExpenses)}
                balances={chartRows(reportBalances)}
                charges={chartRows(reportCharges)} receipts={chartRows(reportReceipts)} />
            {tab === "Outstanding" && jump("Payments", reportScope, "View all matching charges")}
          </>
        )}
        {page === "Settings" &&
          panel(
            "Account",
            exitDemo ? (
              <p className="row notice">{tr("Exit the demo to manage your account.")}</p>
            ) : user.email ? (
              <Account key={user.email} user={user} cloud={cloud} changePassword={settings} logout={logout} />
            ) : (
              <div className="row notice">
                {tr("Demo data is stored in this browser. Use sample information only. Configure Supabase for private accounts.")}
                <button
                  onClick={() => {
                    if (confirm(tr("Clear all local records and start empty?")))
                      save(empty())
                        .then(() => go("Dashboard"))
                        .catch((e) => setError(e.message));
                  }}
                >
                  {tr("Clear demo records")}
                </button>
              </div>
            ),
          )}
        {page === "Settings" && panel(
          "Language",
          <div className="row notice">
            <LanguageSelector />
          </div>,
        )}
        {page === "Settings" && !exitDemo && panel(
          "Guided demo",
          <div className="row notice">
            {tr("Practice with temporary data. Your records stay unchanged.")}
            <button onClick={startDemo}>{tr("Explore with demo data")}</button>
          </div>,
        )}
        {page === "Settings" && <RecordHistory db={db} names={names} actor={user.id}
          restore={shared ? null : restoreDeleted} />}
        {page === "Settings" && access}
        {exitDemo && phase === "manager" && onDestination &&
          <PracticeInvitation finish={() => changeTour({ phase: "complete", invited: true })} />}
      </main>
      {request && <RecordDialog request={request} close={() => setRequest(null)} commit={commitRecord} />}
      {workForm && <WorkForm key={action.kind} {...{ action, db, names, today }}
        actor={user.id} close={() => setAction(null)}
        viewBill={bill => { setAction(null); go("Bills", { property: bill.property, bill: bill.id, ...(bill.expense && { agreement: bill.shares[0].agreement }) }); }}
        save={async (data, guided) => {
          await save(logEdits(db, data, user.id));
          if (guided) {
            go("Requests");
            setRequestTip({ id: data.requests.at(-1).id, button: "cost" });
          }
          setNotice(data.bills.length > db.bills.length ? "Tenant bill added" : "Saved");
        }} />}
      {action && !workForm && (
        <Editor
          actor={user.id}
          key={action.kind}
          {...{ action, db, today, names, accounts, horizon, practiceHint, progress, defaultCurrency, reportingCurrency }}
          setupStep={action.guide ? 0 : setupForm ? step : moveInForm ? 3 : null}
          skipAgreement={practiceForm && action.kind === "Agreement" ? skipStep : undefined}
          guidedPayment={action.kind === "Payment" && expectedCharge}
          save={async (data, allocation) => {
            await save(logEdits(db, data, user.id));
            if (action.kind === "Cancel agreement") {
              setMoveInView(null);
              setFeaturedAgreement(null);
              setFilters({ status: "Cancelled" });
            }
            if (action.kind === "Property" && data.properties.length > db.properties.length) {
              const currency = data.properties.at(-1).currency;
              if (currency !== defaultCurrency) await preferences.change({ defaultCurrency: currency });
            }
            const recordsRentOrBill = action.kind === "Payment" || action.kind === "Record both payments";
            if (recordsRentOrBill) setSavedReceipt(data.entries.at(-1));
            if (practiceForm && action.kind !== "Agreement") {
              const next = { ...practiceRental };
              if (action.kind === "Property") next.property = data.properties.at(-1).id;
              if (data.rooms.length > rooms.length) {
                const room = data.rooms.at(-1);
                next.room = room.id;
                next.property = room.property;
              }
              changeTour({ phase: "setup", rental: next });
            }
            if (expectedCharge && recordsRentOrBill) {
              const payment = data.entries.at(-1);
              if (payment.kind === "Rent" && allocation?.allocations.some(a => a.charge === expectedCharge.id && a.amount > 0)) {
                setMoveInView(null);
                if (phase !== "overdue") setChartCode(payment.currency);
                changeTour({
                  phase: phase === "overdue" ? "paid" : "reports",
                  sample: phase === "sample",
                  receipt: payment,
                });
                window.scrollTo(0, 0);
              }
            }
            if (action.kind === "Agreement") {
              const agreement = data.agreements.at(-1);
              if (practiceForm || practiceRental?.room === agreement.room) {
                changeTour({ phase: "first", agreement: agreement.id });
              }
              go("Agreements");
              setFeaturedAgreement(agreement.id);
              setMoveInView({ id: agreement.id, saved: true });
              return;
            } else if (action.kind === "Tenant" && page === "Tenants" && !action.item?.id) {
              setFilters({});
            } else if (action.guide || (settingUp && !action.item.id && ["Property", "Room"].includes(action.kind))) {
              go("Properties", { setup: true });
            } else if (
              ["Property", "Room"].includes(action.kind) &&
              !action.item.id &&
              (filters.status || filters.query || filters.property)
            ) {
              setFilters(action.kind === "Room" && filters.property
                ? { property: data.rooms.at(-1).property } : {});
            }
            setNotice(
              {
                "Settle deposit": "Deposit settled",
                "Cancel bill": "Bill cancelled",
                "Cancel agreement": "Agreement cancelled",
                Payment: "Payment recorded",
                "Record both payments": "Payment recorded",
                Deposit: "Deposit transaction recorded",
                "Refund credit": "Refund recorded",
                "Void transaction": "Transaction voided",
                "Edit conversion": "Exchange rate saved",
                "Change rent": "Rent updated",
                "End agreement": "Agreement updated",
                "Manage inventory": "Inventory saved",
                "Check returns": "Returns saved",
              }[action.kind] || action.kind + " saved",
            );
          }}
          close={(data, intent) => {
            const tenant = action.defaults?.assign;
            if (intent === "assign") assignTenant(data.tenants.at(-1).id);
            else if (tenant && data?.rooms) {
              const room = data.rooms.at(-1);
              if (data.rooms.length > rooms.length)
                open("Agreement", {}, { tenant, property: room.property, room: room.id });
              else open("Room", {}, { assign: tenant, property: data.properties.at(-1).id });
            } else setAction(null);
          }}
        />
      )}
    </div>
  );
}
