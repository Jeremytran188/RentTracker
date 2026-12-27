import { calendarDate as date, tr, locale, chargeName, roomName, transactionName } from "./i18n.mjs";
import { CurrencySelector, ConversionDetails, useConversion, useCurrencyPreferences } from "./currency-controls";
import { reportLines, conversionHeaders, conversionCells } from "./exchange.mjs";
import { codes, currencyLabel, decimal, scale, withCurrencies, groupedMoney } from "./currency.mjs";
import { LanguageSelector } from "./language";
import ManagerGuide from "./manager-guide";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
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
import { agreementStatus, matchesWindow, withoutProperty } from "./rental-workflows.mjs";
import { empty, add, ledger, money, types } from "./ledger.mjs";
import Dashboard from "./dashboard";
import { collectedRent, dashboardData, dayGap } from "./dashboard-data.mjs";
import Editor from "./editor";
import Tenants from "./tenants";
import Properties from "./properties";
import { occupancy, roomStatuses } from "./room-status.mjs";
import { balanceRows, cutoff, outstanding, periods, reportTotals, snapshot, todayBalances } from "./report-data.mjs";
import ReportCharts, { ReportSummary } from "./report-charts";
const nav = {
  Dashboard: LayoutDashboard,
  Properties: Building2,
  Tenants: Users,
  Agreements: ScrollText,
  Payments: Wallet,
  Bills: ReceiptText,
  Deposits: ShieldCheck,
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
const initials = (name) =>
  name
    .split(" ")
    .slice(0, 2)
    .map((s) => s[0])
    .join("");
function describeBills(arrangements) {
  const groups = new Map();
  for (const [type, rule] of Object.entries(arrangements)) {
    if (!groups.has(rule)) groups.set(rule, []);
    groups.get(rule).push(type);
  }
  if (groups.size === 1) return tr("All bills ·") + " " + tr(groups.keys().next().value);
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
              .replace(/^([\s]*[=+@-])/, "'$1")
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
  Received: "Deposit received",
  Applied: "Deposit applied",
  Deducted: "Deposit deducted",
  Returned: "Deposit returned",
};

function Filters({ page, today, db, index, names, filters, update, guidedTenant }) {
  const [expanded, setExpanded] = useState(false);
  const tenantSelect = useRef(null);
  useEffect(() => {
    if (expanded && guidedTenant) {
      tenantSelect.current.focus({ preventScroll: true });
      tenantSelect.current.scrollIntoView({ block: "center" });
    }
  }, [expanded, guidedTenant]);
  const { properties, rooms, tenants, agreements } = db;
  const { property, room, tenant, from, to } = filters;
  const dashboard = page === "Dashboard";
  const showPeriod = dashboard && (filters.tab === "Income" || filters.tab === "Outstanding");
  const presets = showPeriod || page === "Payments";
  const showDates = page !== "Agreements" && (!dashboard || showPeriod) &&
    (page !== "Deposits" || filters.view === "history");
  const search = page === "Agreements" || page === "Payments";
  const ranges = periods(today);
  const quickPeriods = page === "Payments" && filters.view !== "history" ? {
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
  const description = [
    filters.currency,
    names[filters.agreement] ||
      [names[tenant], names[room] || (!dashboard && names[property])].filter(Boolean).join(" · "),
    showDates && from && tr("From") + " " + date(from),
    showDates && to && tr("Through") + " " + date(to),
    quickPeriods[filters.window],
    filters.view === "history" && tr(filters.collected ? "Rent received" : transactionTypes[filters.transactionType]),
    tr(filters.status), tr(filters.billType), tr(filters.billStatus),
    showPeriod && filters.asOf && tr("As of") + " " + date(cutoff(filters, today)),
  ]
    .filter(Boolean)
    .join(" · ");
  function change(key, value) {
    const next = changeLocationFilter(filters, key, value, agreements, index);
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
      <div className="filter-toggle">
        <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
          data-guided={guidedTenant && !expanded ? "true" : undefined}>
          <ListFilter size={17} /> {tr("Filters")}
          {guidedTenant && !expanded && (
            <em className="task-pointer" aria-hidden="true">
              <ArrowUp size={20} strokeWidth={3} /> {tr("Open filters")}
            </em>
          )}
        </button>
        {showPeriod && periodPicker}
        {search && <input className="rental-search" type="search" aria-label={tr("Search tenants")}
          placeholder={tr("Search tenants")} value={filters.query || ""}
          onChange={e => change("query", e.target.value)} />}
        <span>{description}</span>
        {(description || filters.query || (presets && filters.custom) || (filters.category && filters.view !== "history")) && (
          <button onClick={() => update(dashboard
            ? { tab: filters.tab, property }
            : { view: filters.view, tab: filters.tab })}>
            {tr("Clear filters")}
          </button>
        )}
      </div>
      {expanded && (
        <div className="filters">
          {Object.entries(options).map(([label, xs]) => {
            const key = label.toLowerCase();
            const guide = key === "tenant" && guidedTenant;
            return (
              <label key={key}>
                {tr(label)}
                {guide && <span id="tenant-hint" className="tenant-hint">{tr("Choose")} {guidedTenant}</span>}
                <select
                  ref={key === "tenant" ? tenantSelect : null}
                  aria-label={tr(label)}
                  aria-describedby={guide ? "tenant-hint" : undefined}
                  data-guided={guide ? "true" : undefined}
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
              {["Active", "Upcoming", "Ending soon", "Ended"].map(s => <option key={s} value={s}>{tr(s)}</option>)}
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
                {["Paid", "Partially paid", "Unpaid", "Overdue", "Cancelled"].map(s => <option key={s} value={s}>{tr(s)}</option>)}
              </select>
            </label>
          </>}
          {!showPeriod && periodPicker && <label>{tr("Period")}{periodPicker}</label>}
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
            <label>{tr("As of")}
              <input type="date" max={today} value={cutoff(filters, today)}
                onChange={e => update({ ...filters, asOf: e.target.value })} />
            </label>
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
  const [currency, setCurrency] = useState("");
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
      <ReportSummary tab="Today" totals={totals} onSelect={setCurrency}
        currency={totals.find(row => row.currency === currency)?.currency || totals[0].currency} />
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
      const saved = window.history.state?.rental;
      return restoreLocation(exitDemo ? null : saved, workspaceId);
    }),
    [action, setAction] = useState(null),
    [createdId, setCreatedId] = useState(null),
    [tour, setTour] = useState(exitDemo ? { phase: "intro" } : null),
    [revealed, setRevealed] = useState(null),
    [menu, setMenu] = useState(false),
    [notice, setNotice] = useState(""),
    [error, setError] = useState("");
  const { page, filters: savedFilters } = location;
  const tab = savedFilters.tab || "Overview";
  const dashboard = page === "Dashboard";
  const reporting = dashboard && (tab === "Income" || tab === "Outstanding");
  const showingOverview = dashboard && !reporting;
  // Remember financial filters across tabs without applying them to live charges or payments.
  const filters = showingOverview ? { property: savedFilters.property, setup: savedFilters.setup } : savedFilters;
  const phase = tour?.phase;
  const practiceRental = tour?.rental;
  const [sampleAgreements] = useState(() => exitDemo && new Set(db.agreements.map(a => a.id)));
  function changeTour(next) {
    setRevealed(null);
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
    document.title = tr(page) + " | Rent Tracker";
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
      setCreatedId(null);
      setError("");
      setNotice("");
    }
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [workspaceId]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), notice === "Payment recorded" ? 9000 : 3500);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (!menu) return;
    sidebar.current.querySelector("[aria-current]").focus();
    const desktop = window.matchMedia("(min-width: 961px)");
    const close = () => setMenu(false);
    desktop.addEventListener("change", close);
    return () => desktop.removeEventListener("change", close);
  }, [menu]);
  function navigate(p, f, replace) {
    const rental = { page: p, filters: f, owner: workspaceId };
    if (replace) window.history.replaceState({ rental }, "");
    else window.history.pushState({ rental }, "");
    setLocation(rental);
  }
  const setFilters = (f) => {
    if (page === "Agreements") setCreatedId(null);
    navigate(page, f, true);
  };
  const go = (p, f = {}) => {
    setCreatedId(null);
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
    Object.values(db)
      .flat()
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
  const selected = agreements.filter(match);
  const scopedCharges = reportAccounts.charges.filter(c => match(index[c.agreement]));
  const filtered = scopedCharges.filter(c => inRange(c.due));
  const balances = reporting ? outstanding(filtered, asOf) : [];
  const transactions = reportAccounts.entries.filter(
    (e) => match(index[e.agreement]) && inRange(e.date),
  );
  const payments = transactions.filter(e => ["Rent", "Bill", "Applied"].includes(e.kind));
  const historyRows = filters.collected ? transactions.filter(collectedRent)
    : filters.transactionType ? transactions.filter(e => e.kind === filters.transactionType)
    : transactions;
  const dep = transactions.filter((e) => !["Rent", "Bill"].includes(e.kind));
  const matchingBills = bills.filter(
    (b) => (!filters.billType || filters.billType === b.kind) && inRange(b.due) && b.shares.some((s) => match(index[s.agreement])),
  );
  const showHistory = filters.view === "history";
  const visibleCharges = filtered.filter(c => {
    if (!matchesWindow(c, today, filters.window)) return false;
    return !filters.category || (c.left && (filters.category === "Outstanding" || c.type === filters.category));
  });
  const receipt = tour?.receipt;
  const collecting = phase === "overdue" || phase === "sample";
  const practice = collecting && charges.find(c =>
    sampleAgreements.has(c.agreement) && c.left && c.due < today && c.type === "Rent");
  const recording = practice && page === "Payments" && !showHistory &&
    visibleCharges.includes(practice);
  const filteringReport = phase === "reports" && reporting && tab === "Income";
  const receiptTenant = receipt && index[receipt.agreement]?.tenant;
  const reported = filteringReport && filters.tenant === receiptTenant &&
    transactions.some((e) => e.id === receipt.id);
  const overdueFilters = { window: "Overdue", category: "Rent" };
  const rentReceived = groupedMoney(payments.filter(collectedRent), "amount", selected);
  const rentDue = balances.filter(c => c.type === "Rent");
  const foundReceipt = phase === "reports" && page === "Payments" && showHistory &&
    historyRows.some(e => e.id === receipt.id);
  const practiceStep = practiceRental ? Object.keys(practiceRental).length : -1;
  const stepNumber = {
    setup: practiceStep + 1, first: 5, sample: 5, reports: foundReceipt ? 7 : 6,
    overdue: 8, paid: 8, manager: 9, complete: 10,
  }[phase];
  const progress = stepNumber && tr("Step {{step}} of {{total}}", { step: stepNumber, total: 10 });
  const guideTarget = collecting && practice ? (recording ? "record" : "overdue")
    : filteringReport && !reported ? "filter" : null;
  const showTask = !action && !menu && !foundReceipt &&
    (collecting || phase === "reports") && (!guideTarget || guideTarget !== revealed) &&
    !(guideTarget === "overdue" && revealed === "record");
  const pointing = practice && !showTask && !action && !menu;
  const showingTarget = !!guideTarget && !showTask && !action && !menu;
  const showEndButton = practiceRental || showingTarget || foundReceipt;
  const highlightedReceipt = foundReceipt ? receipt.id : null;
  useEffect(() => {
    if (highlightedReceipt && receiptRow.current) {
      receiptRow.current.focus({ preventScroll: true });
      receiptRow.current.scrollIntoView({ block: "center" });
    }
  }, [highlightedReceipt]);
  function revealTask() {
    setRevealed(guideTarget);
    requestAnimationFrame(() => {
      const target = document.querySelector("[data-guided]");
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "center" });
    });
  }
  const scope = selected.length ? selected : properties.filter(p => !filters.property || filters.property === p.id);
  const overview = showingOverview && dashboardData(filtered, payments, selected, today);
  const target = dashboard && !filters.property && !filters.room && !filters.agreement
    ? reportingCurrency : "";
  // Without an explicit end date, do not include the ledger's one-year projection.
  const scheduled = reporting ? filtered.filter(c => c.type === "Rent" &&
    (c.due <= asOf || filters.to || filters.from > asOf)) : [];
  const lines = !target ? [] : showingOverview ? reportLines({
    receipts: overview.collected, asOf: today,
    balances: [...overview.overdueRent, ...overview.rentSoon, ...overview.bills],
  }) : reportLines({
    charges: scheduled,
    receipts: transactions, balances, asOf,
  });
  const conversion = useConversion(lines, target, cloud);
  const converted = conversion.data;
  const dashboardValues = showingOverview && converted &&
    new Map([...converted.balances, ...converted.receipts].map(r => [r.original, r]));
  const units = converted ? [target] : codes(scope);
  const reportReceipts = converted?.receipts || transactions;
  const reportBalances = converted?.balances || balances;
  const reportCharges = converted?.charges || scheduled;
  const totals = reporting ? reportTotals(tab, units, {
    charges: reportCharges, receipts: reportReceipts, balances: reportBalances,
  }) : [];
  const chartCurrency = totals.find(row => row.currency === chartCode)?.currency ||
    totals[0]?.currency || units[0] || defaultCurrency;
  const chartRows = rows => rows.filter(r => r.currency === chartCurrency);
  const paymentScope = converted || units.length < 2 ? throughReport : { ...throughReport, currency: chartCurrency };
  const totalsScope = converted ? [{ currency: target }] : scope;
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
          e.currency,
          ...(converted ? conversionCells(converted.receipts[i], "amount") : []),
        ];
      }),
    ]);
  async function deleteProperty(property) {
    if (shared) return;
    const next = withoutProperty(db, property.id);
    if (!confirm([
      tr("Permanently delete {{name}}?", { name: property.name }),
      property.address,
      "",
      tr("This deletes all rooms, agreements (including active and future ones), bills, payments and deposit history for this property. Tenant profiles are kept. This cannot be undone."),
    ].join("\n"))) return;
    try {
      await save(next);
      if (practiceRental?.property === property.id) endTour();
      setFilters({});
      setNotice(tr("Deleted {{name}}", { name: property.name }));
      setError("");
    } catch (e) {
      setError(e.message);
    }
  }
  async function archive(table, x) {
    if (
      !x.archived &&
      agreements.some(
        (a) =>
          (table === "tenants" ? a.tenant === x.id : table === "rooms"
            ? a.room === x.id
            : index[a.room].property === x.id) &&
          (!a.end || a.end >= today),
      )
    )
      return setError("End current and future agreements before archiving.");
    if (!x.archived && !confirm(
      tr("Archive {{name}}?", { name: x.name }) + " " +
      (table === "properties" ? tr("Its rooms will also be hidden.") + " " : "") +
      tr("Rental and payment history will be preserved. You can restore it later.")
    )) return;
    try {
      await save({
        ...db,
        [table]: db[table].map((r) =>
          r === x ? { ...x, archived: !x.archived } : r,
        ),
      });
      if (table === "properties" && filters.property === x.id) setFilters({});
      setNotice(tr(x.archived ? "{{name}} restored" : "{{name}} archived", { name: x.name }));
      setError("");
    } catch (e) {
      setError(e.message);
    }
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
  const created = index[createdId];
  const firstAgreement = phase === "first" ? tour.agreement : createdId;
  const firstRent = firstAgreement && charges.find(c => c.agreement === firstAgreement && c.type === "Rent");
  const remainingDeposit = created && created.deposit - (accounts.held[createdId] || 0);
  const recordFirst = firstRent?.left > 0 && (
    <button className="primary" onClick={() => open("Payment", {}, {
      agreement: firstAgreement, kind: "Rent", target: firstRent.id, amount: firstRent.left / scale(firstRent.currency),
    })}>{tr("Record first payment")}</button>
  );
  const nextActions = created && phase !== "first" && (
    <div className="rental-next">
      <strong><Check size={16} /> {tr("Agreement saved")}</strong>
      {(remainingDeposit > 0 || !!firstRent?.left) && <p>
        {tr("Record only payments you’ve received.")}
      </p>}
      <div>
        {remainingDeposit > 0 && <button onClick={() => open("Deposit", {}, {
          agreement: createdId, kind: "Received", amount: remainingDeposit / scale(created.currency),
        })}>{tr("Record deposit")}</button>}
        {recordFirst}
        {Object.values(created.arrangements).includes("Shared") && (
          <button onClick={() => open("Bill", {}, { property: index[created.room].property })}>{tr("Add bill")}</button>
        )}
        <button className="link" onClick={() => setCreatedId(null)}>{tr("Done")}</button>
      </div>
    </div>
  );
  const jump = (p, f = {}, title = "View all") => (
    <button className="link" onClick={() => go(p, f)}>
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
          const lateDays = dashboard && status === "Overdue" && dayGap(c.due, today);
          return (
            <div className={page === "Bills" ? "line bill-share" : "line"} key={c.id}>
              {person(c.agreement)}
              {page !== "Bills" && <span>
                {chargeName(c)}
                <small>{date(c.due)}</small>
              </span>}
              <span className="value">
                {money(c.left || c.amount, c.currency)}
                {c.left > 0 && c.left < c.amount && (
                  <small>{dashboard ? tr("of") + " " + money(c.amount, c.currency) : <>{tr("Remaining")}<br />{tr("Paid")} {money(c.amount - c.left, c.currency)} {tr("of")} {money(c.amount, c.currency)}</>}</small>
                )}
              </span>
              <span>
                <b className={status.split(" ")[0]}>
                  {lateDays
                    ? tr("day late", { count: lateDays })
                    : tr(status)}
                </b>
                {c.left > 0 && c.left < c.amount && <small className="part-paid">{tr("Part paid")}</small>}
              </span>
              {c.left ? (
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
              {money(e.amount, e.currency)}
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
                  : "1 " + currencyLabel(e.currency) + " = " + e.fx.rate + " " + currencyLabel(e.fx.currency)}</p>}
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
  const steps = ["Property", "Room", "Tenant", "Agreement"];
  const emptySections = {
    Agreements: "An agreement connects a tenant to a room and sets the rent and dates.",
    Payments: "Your first agreement creates a rent schedule. Record payments here as you receive them.",
    Bills: "Choose shared utilities in an agreement to split bills between tenants here.",
    Deposits: "Set a deposit in an agreement to track how much you hold and what to return.",
  };
  const available = properties.filter((p) => !p.archived);
  const step = !available.length
    ? 0
    : !live.length
      ? 1
      : !availableTenants.length
        ? 2
        : 3;
  const title = needsSetup ? steps[step] : actions[page];
  const destination = ["Properties", "Properties", "Tenants", "Agreements"][practiceStep];
  const onDestination = page === destination;
  const practiceText = practiceRental && (!onDestination
    ? tr("Open {{page}} in the navigation menu.", { page: tr(destination) })
    : practiceStep === 1
      ? tr("Select + Add room on the {{property}} card.", { property: names[practiceRental.property] })
      : tr("Select {{action}}.", { action: tr("Add " + steps[practiceStep].toLowerCase()) }));
  const practiceForm = practiceRental && action && !action.item?.id &&
    action.kind === steps[practiceStep] &&
    (practiceStep !== 1 || action.defaults?.property === practiceRental.property);
  const practiceHint = practiceForm && [
    tr("Try Sunrise House at 12 Oak Street. Choose Multiple rooms, then select Save."),
    tr("Enter a room name, such as Studio 1, then select Save."),
    tr("Enter a name, such as Alex Morgan, then select Save tenant."),
    tr("Check the preselected property, room and tenant. Enter $900 for rent, choose No separate bills, then select Review."),
  ][practiceStep];
  useEffect(() => {
    if (!practiceRental || action || menu) return;
    if (practiceStep === 1 && onDestination) {
      document.querySelector("[data-practice-room]")?.scrollIntoView({ block: "center" });
    } else window.scrollTo(0, 0);
  }, [practiceRental, practiceStep, onDestination, action, menu]);
  const instructions = [
    "Enter a name you’ll recognize and the street address.",
    "Name the room or unit you want to rent out.",
    "Enter the tenant’s full name. You can add contact details later.",
    "Check the room and tenant, set the rent and dates, then choose whether to share bills.",
  ];
  function start() {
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
      if (practiceStep === 3) Object.assign(defaults, practiceRental);
    }
    if (title === "Payment" || title === "Deposit") {
      if (dashboard && filters.property) defaults.property = filters.property;
      defaults.agreement = selected.length === 1 ? selected[0].id : "";
      if (title === "Payment" && !showHistory && filters.category === "Bill")
        defaults.kind = "Bill";
    }
    open(title, {}, defaults,
      needsSetup && { step: step + 1, text: instructions[step] });
  }
  const endButton = <button onClick={endTour}>{tr("End tour")} <X size={16} /></button>;
  const primary = title && (
    <button className="primary" data-practice={onDestination && title === steps[practiceStep] || undefined} onClick={start}>
      <Plus size={18} />
      {title === "Payment"
        ? tr("Record payment")
        : title === "Deposit"
          ? tr("Deposit transaction")
          : tr("Add " + title.toLowerCase())}
    </button>
  );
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
          {Object.entries(nav).map(([p, Icon]) => (
            <button
              key={p}
              data-practice={p === destination && !onDestination || undefined}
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
          ))}
        </nav>
        {page !== "Settings" && <LanguageSelector />}
        <button className="profile" onClick={() => go("Settings")}>
          <i>{(user.email || "Demo")[0].toUpperCase()}</i>
          <span>
            {user.email || (exitDemo ? tr("Demo workspace") : tr("Local workspace"))}
            <small>{shared ? tr("Property manager") : user.email ? tr("Landlord") : exitDemo ? tr("Temporary preview") : tr("Saved in this browser")} · {currencyLabel(defaultCurrency)}</small>
          </span>
        </button>
      </aside>
      <main inert={menu}>
        <div className="mobile">
          <button
            ref={menuButton}
            data-practice={!!practiceRental && !onDestination || undefined}
            aria-label={tr("Menu")}
            aria-expanded={menu}
            onClick={() => setMenu(true)}
          >
            <Menu />
          </button>
          {brand}
        </div>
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
              {showingTarget && <strong>{progress}</strong>}
              {showEndButton && endButton}
              {!tour && (
                <button onClick={() => changeTour({ phase: "intro" })}>{tr("Guided demo")}</button>
              )}
              <button onClick={exitDemo}>{tr("Exit demo")}</button>
            </div>
            {practiceRental && (
              <div className="practice-instructions" role="status">
                <strong>{progress} · {tr(destination)}</strong>
                <p>{practiceText}</p>
              </div>
            )}
            {phase === "first" && !action && !menu && (
              <DemoTask dismiss={endTour}>
                <header><small>{progress} · {tr("Payments")}</small>{endButton}</header>
                <h2 id="task-title">{tr("Agreement saved")}</h2>
                {recordFirst ? (
                  <>
                    <p>{tr("Now record the first rent payment of {{amount}} from {{name}}.", {
                      amount: money(firstRent.left, firstRent.currency), name: names[index[firstAgreement].tenant],
                    })}</p>
                    {recordFirst}
                  </>
                ) : (
                  <>
                    <p>{tr("There’s no first payment to record. Practice with a sample tenant instead.")}</p>
                    <button className="primary" onClick={() => startOverdueTask(true)}>{tr("Skip to sample payment")}</button>
                  </>
                )}
              </DemoTask>
            )}
            {phase === "intro" && (
              <DemoTask key="intro" dismiss={endTour}>
                <header>
                  <small>{tr("Guided demo")}</small>
                  {endButton}
                </header>
                <div>
                  <h2 id="task-title">{tr("Add a property and a tenant")}</h2>
                  <p>{tr("Set up a rental, record the first payment and check Income. Then collect overdue rent on a sample rental and learn how to invite a manager.")}</p>
                  <p>{tr("Use made-up details. Your changes disappear when you exit or refresh.")}</p>
                </div>
                <button className="primary" onClick={startRentalTask}>{tr("Start rental setup")} <ChevronRight size={16} /></button>
              </DemoTask>
            )}
            {showTask && (
              <DemoTask key={reported ? "totals" : guideTarget || phase} dismiss={endTour}>
                <header>
                  <small>{progress} · {tr(receipt ? "Income" : "Payments")}</small>
                  {endButton}
                </header>
                {receipt ? reported ? (
                  <div>
                    <h2 id="task-title">{tr("Read {{name}}’s rent totals", { name: names[receiptTenant] })}</h2>
                    <p>{tr("Rent received is {{total}}, including the {{amount}} you just recorded.", { total: rentReceived, amount: money(receipt.amount, receipt.currency) })}</p>
                    <p>{rentDue.length
                      ? <>{tr("Rent due & overdue shows {{amount}} still unpaid.", { amount: groupedMoney(rentDue, "left", selected) })}</>
                      : tr("All rent due for this period is paid.")}</p>
                  </div>
                ) : filteringReport ? (
                  <div>
                    <h2 id="task-title">{tr("Filter Income by tenant")}</h2>
                    <p>{tr("Open Filters to find payments from {{name}}.", { name: names[receiptTenant] })}</p>
                  </div>
                ) : (
                  <>
                    <div>
                      <h2 id="task-title">{tr("Payment recorded")}</h2>
                      <p>{tr("You recorded {{amount}} in rent. Open Income to find this payment among all your rentals.", { amount: money(receipt.amount, receipt.currency) })}</p>
                    </div>
                    <button className="primary" onClick={() => go("Dashboard", { tab: "Income" })}>
                      {tr("Open Income")} <ChevronRight size={16} />
                    </button>
                  </>
                ) : recording ? (
                  <div>
                    <h2 id="task-title">{tr("Record a rent payment")}</h2>
                    <p>{tr("Select Record beside {{name}} for the {{amount}} rent due {{date}}.", { name: names[practice.agreement], amount: money(practice.left, practice.currency), date: date(practice.due) })}</p>
                  </div>
                ) : practice ? (
                  <>
                    <div>
                      <h2 id="task-title">{tr("Find overdue rent")}</h2>
                  <p>{tr("Now practice with {{name}}, a sample tenant who has overdue rent.", { name: names[index[practice.agreement].tenant] })} {showingOverview ? <>{tr("Select Overdue rent to see which payments are late.")}</> : tr("Open the overdue charges to continue.")}</p>
                    </div>
                    {!showingOverview && <button className="primary" onClick={() => go("Payments", overdueFilters)}>{tr("View overdue charges")}</button>}
                  </>
                ) : (
                  <h2 id="task-title">{tr("No sample rent is overdue. Continue to manager access.")}</h2>
                )}
                {reported && (
                  <button className="primary" onClick={() => go("Payments", { view: "history", tenant: receiptTenant })}>
                    {tr("Open payment history")} <ChevronRight size={16} />
                  </button>
                )}
                {((practice && (showingOverview || recording)) || (filteringReport && !reported)) && (
                  <button className="primary" onClick={revealTask}>
                    {tr("Show me where")} <ChevronRight size={16} />
                  </button>
                )}
                {collecting && !practice && (
                  <button className="primary" onClick={() => changeTour({ phase: "manager" })}>{tr("Continue")}</button>
                )}
              </DemoTask>
            )}
            {phase === "paid" && (
              <DemoTask dismiss={endTour}>
                <header><small>{progress} · {tr("Payments")}</small>{endButton}</header>
                <h2 id="task-title">{tr("Payment recorded")}</h2>
                <p>{tr("You recorded {{amount}} from {{name}}. Next, learn how to invite a manager.", {
                  amount: money(receipt.amount, receipt.currency), name: names[receiptTenant],
                })}</p>
                <button className="primary" onClick={() => changeTour({ phase: "manager" })}>{tr("Continue")}</button>
              </DemoTask>
            )}
            {phase === "manager" && (
              <DemoTask dismiss={endTour}>
                <header><small>{progress} · {tr("Shared access")}</small>{endButton}</header>
                <h2 id="task-title" tabIndex={-1}>{tr("How to add a manager")}</h2>
                <p>{tr("Follow these steps in your own account after exiting the demo.")}</p>
                <ManagerGuide />
                <button className="primary" onClick={() => changeTour({ phase: "complete" })}>{tr("Continue")}</button>
              </DemoTask>
            )}
            {phase === "complete" && (
              <DemoTask dismiss={endTour}>
                <small>{progress}</small>
                <h2 id="task-title">{tr("Tour complete")}</h2>
                <p>{tr("Keep exploring the demo or select Exit demo to return to your portfolio. Demo changes won’t be saved.")}</p>
                <button className="primary" onClick={endTour}>{tr("Finish tour")} <Check size={16} /></button>
              </DemoTask>
            )}
          </div>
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
              onChange={e => setFilters(changeLocationFilter(savedFilters, "property", e.target.value, agreements, index))}>
              <option value="">{tr("All properties")}</option>
              {properties.map(p => <option key={p.id} value={p.id}>{names[p.id]}{p.archived ? " " + tr("(archived)") : ""}</option>)}
            </select>
          )}
          {!needsSetup && (!dashboard || (showingOverview && selected.length > 0)) && primary}
          {!needsSetup && reporting && (
            <button className="primary" disabled={conversion.loading} onClick={() => exportDialog.current.showModal()}>
              <Download size={16} /> {tr("Export CSV")}
            </button>
          )}
        </header>
        {error && <p role="alert">{tr(error)}</p>}
        {notice && (
          <div role="status" className="toast">
            <Check size={18} />
            {tr(notice)}
            {notice === "Payment recorded" && savedReceipt && (
              <button onClick={() => {
                const { id, agreement, date } = savedReceipt;
                go("Payments", { view: "history", agreement, from: date, to: date, receipt: id });
              }}>{tr("View receipt")}</button>
            )}
          </div>
        )}
        {welcome && (
          <article className="setup">
            <h2>{tr("Welcome to Rent Tracker")}</h2>
            <p>{tr("How would you like to get started?")}</p>
            <div className="welcome-options">
              <button onClick={() => go("Properties")}>
                <Building2 />
                <strong>{tr("Set up my properties")}</strong>
                <span>{tr("Add properties and rooms now, even if they’re vacant.")}</span>
              </button>
              <button onClick={() => go("Dashboard", { setup: true })}>
                <ScrollText />
                <strong>{tr("Set up my first rental")}</strong>
                <span>{tr("Add a property, room and tenant, then set rent and choose which bills to share.")}</span>
              </button>
              <button onClick={startDemo}>
                <ChartColumn />
                <strong>{tr("Explore with demo data")}</strong>
                <span>{tr("Add a property and tenant, record rent and find the payment in Income using temporary records.")}</span>
              </button>
            </div>
          </article>
        )}
        {needsSetup && !welcome && (
          <article className="setup">
            {dashboard ? <>
              <h2>{tr("Set up your first rental")}</h2>
              <ol className="setup-steps">
                {steps.map((label, i) => {
                  const done = [available.length, live.length, availableTenants.length, agreements.length][i] > 0;
                  return <li key={label} aria-current={i === step ? "step" : undefined}>
                    {done ? <Check size={16} aria-label={tr("Completed")} /> : i + 1}
                    {tr(label)}
                  </li>;
                })}
              </ol>
              <p>{tr(instructions[step])}</p>
            </> : <p>{tr(emptySections[page])}</p>}
            {primary}
          </article>
        )}
        {dashboard && !needsSetup && (
          <div className="switcher dashboard-tabs" role="group" aria-label={tr("Dashboard view")}>
            {["Overview", "Income", "Outstanding"].map(name =>
              <button key={name} aria-pressed={tab === name}
                onClick={() => setFilters({ ...savedFilters, tab: name })}>{tr(name)}
              </button>)}
          </div>
        )}
        {showingOverview && !needsSetup && (
          <>
          {!filters.property &&
            <div className="fx-options"><CurrencySelector preferences={preferences} /></div>}
          <ConversionDetails conversion={conversion} target={target} />
          <Dashboard data={overview} conversion={dashboardValues} scope={totalsScope} key={filters.property || "all"} property={filters.property}
            currentBalances={<CurrentBalances property={filters.property}
              {...{ today, db, accounts, inventory, index, names, reportingCurrency, cloud }} />}
            {...{ today, inventory, names, pointing, overdueFilters,
              go, jump, panel, blank, person, date, chargeList, history, rentOut }} /></>
        )}
        {page === "Properties" && (
          <Properties practiceProperty={practiceStep === 1 ? practiceRental.property : null}
            deleteProperty={shared ? undefined : deleteProperty}
            {...{ properties, inventory, summary, names, filters, setFilters,
            open, go, archive, rentOut, date }} />
        )}
        {page === "Tenants" && (
          <Tenants {...{ db, accounts, names, today, filters, setFilters, open, go, archive, date, live, assignTenant }} />
        )}
        {!needsSetup &&
          (reporting || ["Agreements", "Payments", "Deposits", "Bills"].includes(page)) && (
            <Filters
              key={page}
              {...{ page, today, db, index, names, filters }}
              update={setFilters}
              guidedTenant={filteringReport && !reported && !showTask && names[receiptTenant]}
            />
          )}
        {page === "Agreements" && !needsSetup && <Agreements
          selected={created ? [created, ...selected.filter(a => a !== created)] : selected}
          {...{ accounts, today, names, index, date, open, jump, describeBills, blank, createdId, nextActions }} />}
        {page === "Bills" && !needsSetup && <Bills
          {...{ db, accounts, filtered, matchingBills, today, names, date, filters, open, history, chargeList, blank }} />}
        {page === "Deposits" && !needsSetup && <Deposits update={setFilters}
          {...{ selected, accounts, today, person, open, history, dep, blank, panel, filters }} />}
        {page === "Payments" && !needsSetup && <Payments update={setFilters}
          {...{ filters, today, scopedCharges, visibleCharges, selected, accounts, historyRows, history, exportButton, panel, chargeList }} />}
        {reporting && !needsSetup && (
          <>
            <dialog ref={exportDialog} aria-label={tr("Export CSV")}>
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
            {!filters.property && !filters.room && !filters.agreement &&
              <div className="fx-options">
                <CurrencySelector preferences={preferences} />
                {!conversion.loading && <small className="hint" role="status">
                  {converted
                    ? tr("Amounts are shown in {{currency}}. Original payments are unchanged.", { currency: currencyLabel(target) })
                    : tr("Amounts are grouped by original currency.")}
                </small>}
              </div>}
            <ConversionDetails conversion={conversion} target={target} />
            {tab === "Income" ? <p className="hint">
              {tr("Period filters receipts by payment date and charges by due date. Receipts and balances include payments through")} {date(asOf)}{tr(". Voids are excluded from all totals.")}
            </p> : <p className="hint">{tr("Unpaid through")} {date(asOf)}</p>}
            <ReportCharts key={JSON.stringify(filters)} currency={chartCurrency}
                viewUnpaid={tenant => go("Payments", { ...paymentScope, tenant, category: "Outstanding" })}
                {...{ filters, today, index, tab, asOf, names, date }}
                totals={totals} onSelect={setChartCode}
                history={tab === "Income" && jump("Payments", { ...paymentScope, view: "history", collected: true }, "Payment history")}
                balances={chartRows(reportBalances)}
                charges={chartRows(reportCharges)} receipts={chartRows(reportReceipts)} />
            {jump("Payments", reportScope, "View all matching charges")}
          </>
        )}
        {page === "Settings" &&
          panel(
            "Account",
            exitDemo ? (
              <p className="row notice">{tr("Exit the demo to manage your account.")}</p>
            ) : user.email ? (
              <div className="row notice">
                {user.email}
                <button onClick={settings}>{tr("Change password")}</button>
                <button onClick={logout}>{tr("Sign out")}</button>
              </div>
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
        {page === "Settings" && panel("Currency", <div className="fx-options">
          <CurrencySelector preferences={preferences} settings />
        </div>)}
        {page === "Settings" && access}
      </main>
      {action && (
        <Editor
          key={action.kind}
          {...{ action, db, today, names, accounts, horizon, practiceHint, progress, defaultCurrency, reportingCurrency }}
          guidedPayment={action.kind === "Payment" && (collecting || phase === "first")}
          save={async (data) => {
            await save(data);
            if (action.kind === "Payment") setSavedReceipt(data.entries.at(-1));
            if (practiceForm && practiceStep < 3) {
              const table = ["properties", "rooms", "tenants"][practiceStep];
              const next = { ...practiceRental, [action.kind.toLowerCase()]: data[table].at(-1).id };
              if (data.rooms.length > rooms.length) next.room = data.rooms.at(-1).id;
              changeTour({ phase: "setup", rental: next });
            }
            if ((collecting || phase === "first") && action.kind === "Payment") {
              const payment = data.entries.at(-1);
              const expected = collecting ? practice?.agreement : tour.agreement;
              if (payment.kind === "Rent" && payment.agreement === expected) {
                setCreatedId(null);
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
              if (practiceForm) {
                changeTour({ phase: "first", agreement: agreement.id });
              }
              go("Agreements");
              setCreatedId(agreement.id);
              return;
            } else if (action.kind === "Tenant" && page === "Tenants" && !action.item?.id) {
              setFilters({});
            } else if (action.guide && action.kind === "Room") {
              const room = data.rooms.at(-1);
              setFilters({ ...filters, property: room.property, room: room.id });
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
                Payment: "Payment recorded",
                Deposit: "Deposit transaction recorded",
                "Void transaction": "Transaction voided",
                "Edit conversion": "Exchange rate saved",
                "Change rent": "Rent updated",
                "End agreement": "Agreement updated",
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
