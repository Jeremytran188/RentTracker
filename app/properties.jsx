import { tr, percentText, roomName } from "./i18n.mjs";
import { useId, useRef, useState } from "react";
import { ChevronDown, Ellipsis, Search, Building2 } from "lucide-react";
import { money } from "./ledger.mjs";
import { occupancy } from "./room-status.mjs";
import { endingLabel } from "./rental-workflows.mjs";
import styles from "./properties.module.css";
import { ArchiveTabs } from "./record-controls";

export function Actions({ name, children }) {
  const id = useId();
  const trigger = useRef(null);
  return (
    <>
      <button ref={trigger} popoverTarget={id} aria-label={tr("Actions for") + " " + name}>
        <Ellipsis size={18} />
      </button>
      <div id={id} popover="auto" className={styles.menu}
        onClick={e => e.currentTarget.hidePopover()}
        onToggle={e => {
          const menu = e.currentTarget;
          if (!menu.matches(":popover-open")) return;
          const rect = trigger.current.getBoundingClientRect();
          menu.style.left = Math.max(8, rect.right - menu.offsetWidth) + "px";
          menu.style.top = (rect.bottom + menu.offsetHeight < innerHeight
            ? rect.bottom : Math.max(8, rect.top - menu.offsetHeight)) + "px";
        }}>
        {children}
      </div>
    </>
  );
}

function Badge({ status, label = tr(status) }) {
  return <span className={styles.badge} data-status={status}>{label}</span>;
}

function Counts({ rows }) {
  const { occupied, total, upcoming, vacant, percent } = occupancy(rows);
  if (!total) return null;
  return (
    <div className={styles.counts}>
      <span>{occupied} {tr("of")} {total} {tr("occupied ·")} {vacant} {tr("vacant")}{upcoming ? " · " + upcoming + " " + tr("upcoming") : ""}</span>
      <progress value={occupied} max={total} aria-label={tr("Occupancy")} />
      <strong>{percentText(percent)}</strong>
    </div>
  );
}

// Only current tenants can have a request.
const rented = row => ["Occupied", "Ending soon"].includes(row.status);

function Room({ row, property, names, open, go, archive, remove, rentOut, date, today, practiceRoom }) {
  const { room, status, agreement, rent } = row;
  const view = () => go("Agreements", { agreement: agreement.id });
  const history = () => go("Agreements", { room: room.id });
  const vacant = status === "Vacant";
  return (
    <div className={styles.room}>
      <strong>{roomName(room)}</strong>
      <span className={styles.tenant}>{agreement ? names[agreement.tenant] : "—"}</span>
      <div className={styles.state}>
        <Badge status={status} label={status === "Ending soon" ? endingLabel(agreement.end, today) : undefined} />
        {status === "Upcoming" && <small>{tr("Starts")} {date(agreement.start)}</small>}
      </div>
      <span className={styles.rent}>
        {rent ? <>{money(rent.amount, property.currency)} <small>{tr(rent.frequency)}</small></> : "—"}
      </span>
      <button className={styles.primary} data-vacant={vacant}
        data-practice-room={vacant && practiceRoom === room.id || undefined}
        onClick={agreement ? view : vacant ? () => rentOut(room) : history}>
        {agreement ? tr("View agreement") : vacant ? tr("Rent out") : tr("History")}
      </button>
      <Actions name={names[room.id]}>
        {rented(row) && <button onClick={() => open("Request", {}, { room: room.id })}>{tr("Add request")}</button>}
        <button onClick={() => go("Requests", { property: property.id, room: room.id })}>{tr("Requests")}</button>
        <button onClick={() => open("Expense", {}, { room: room.id })}>{tr("Add expense")}</button>
        <button onClick={() => go("Expenses", { property: property.id, room: room.id })}>{tr("Expenses")}</button>
        {!property.archived && !room.archived &&
          <button onClick={() => open("Room", room)}>{tr("Edit room")}</button>}
        {status !== "Archived" && <button onClick={history}>{tr("Rental history")}</button>}
        {agreement && <button onClick={() => go("Payments", { agreement: agreement.id, view: "history" })}>{tr("View payments")}</button>}
        {!property.archived && !agreement &&
          <button onClick={() => archive("rooms", room)}>{room.archived ? tr("Restore room") : tr("Archive room")}</button>}
        {property.archived && <button onClick={() => archive("properties", property)}>{tr("Restore property")}</button>}
        {!property.archived && remove?.allowed("rooms", room.id) &&
          <button className={styles.remove} onClick={() => remove.ask("rooms", room)}>{tr("Delete room")}</button>}
      </Actions>
    </div>
  );
}

function PropertyCard({ property, rows, visible, open, archive, practiceProperty, ...actions }) {
  const [expanded, setExpanded] = useState(true);
  const canArchive = !rows.some(row => row.agreement);
  return (
    <article className={styles.card}>
      <header>
        <button className={styles.toggle} aria-expanded={expanded}
          data-practice-room={!expanded && visible.some(row => row.room.id === actions.practiceRoom) || undefined}
          aria-label={(expanded ? tr("Collapse") + " " : tr("Expand") + " ") + property.name}
          onClick={() => setExpanded(!expanded)}>
          <ChevronDown size={18} />
        </button>
        <div className={styles.title}>
          <h2>{property.name}</h2>
          <span>{property.address} · {property.currency}</span>
        </div>
        {property.archived ? <Badge status="Archived" /> :
          <button className={styles.add} data-practice-room={practiceProperty === property.id || undefined} onClick={() => {
            setExpanded(true);
            open("Room", {}, { property: property.id });
          }}>{tr("+ Add room")}</button>}
        <Actions name={property.name}>
          <button onClick={() => open("Expense", {}, { property: property.id })}>{tr("Add expense")}</button>
          <button onClick={() => actions.go("Expenses", { property: property.id })}>{tr("Expenses")}</button>
          {rows.some(rented) && <button onClick={() => open("Request", {}, { property: property.id })}>{tr("Add request")}</button>}
          <button onClick={() => actions.go("Requests", { property: property.id })}>{tr("Requests")}</button>
          {!property.archived && <button onClick={() => open("Property", property)}>{tr("Edit property")}</button>}
          {canArchive && <button onClick={() => archive("properties", property)}>
            {property.archived ? tr("Restore property") : tr("Archive property")}
          </button>}
          {actions.remove?.allowed("properties", property.id) && <button className={styles.remove} onClick={() => actions.remove.ask("properties", property)}>
            {tr("Delete property")}
          </button>}
        </Actions>
      </header>
      <Counts rows={rows} />
      {expanded && (visible.length ? (
        <>
          <div className={styles.columns} aria-hidden="true">
            <span>{tr("Room")}</span><span>{tr("Tenant")}</span><span>{tr("Status")}</span><span>{tr("Rent")}</span><span>{tr("Actions")}</span>
          </div>
          {visible.map(row => <Room key={row.room.id} {...{ row, property, open, archive, ...actions }} />)}
        </>
      ) : (
        <p className="empty">{property.archived ? tr("Restore this property to add rooms.") :
          tr("No active rooms. Choose + Add room to list a room or the whole property.")}</p>
      ))}
    </article>
  );
}

export function PortfolioMetrics({ properties, summary }) {
  const metrics = {
    Properties: properties.filter(p => !p.archived).length,
    Rooms: summary.total,
    Occupied: summary.occupied,
    Vacant: summary.vacant,
    Upcoming: summary.upcoming,
    Occupancy: percentText(summary.percent),
  };
  return (
    <dl className={styles.metrics} aria-label={tr("Portfolio overview")}>
      {Object.entries(metrics).map(([label, value]) =>
        <div key={label}><dt>{tr(label)}</dt><dd>{value}</dd></div>)}
    </dl>
  );
}

export default function Properties({ properties, inventory, summary, filters, setFilters, settingUp, ...actions }) {
  const { property, room, status = "", query = "" } = filters;
  const change = patch => setFilters({ ...filters, room: "", ...patch });
  const term = query.trim().toLowerCase();
  const matches = value => value.toLowerCase().includes(term);
  const archived = status === "Archived";
  const singleRental = settingUp && properties.length === 1 && inventory.length <= 1 &&
    !query && !status && !property && !room && !inventory.some(row => row.status === "Archived");
  const groups = new Map(properties.map(p => [p.id, []]));
  for (const row of inventory) groups.get(row.room.property).push(row);
  const allArchived = !archived && !properties.some(p => !p.archived);
  const cards = [];
  let guideHidden = !!(actions.practiceProperty || actions.practiceRoom);
  for (const p of properties) {
    if ((property && p.id !== property) || (p.archived && !archived)) continue;
    const rows = groups.get(p.id);
    const match = matches(p.name) || matches(p.address);
    const visible = rows.filter(row =>
      (!room || row.room.id === room) &&
      (status ? row.status === status || (status === "Occupied" && row.status === "Ending soon") : row.status !== "Archived") &&
      (match || matches(roomName(row.room)) || (row.agreement && matches(actions.names[row.agreement.tenant]))));
    if (!visible.length && !(match && (!status || (archived && p.archived)))) continue;
    if (p.id === actions.practiceProperty || visible.some(row => row.room.id === actions.practiceRoom)) guideHidden = false;
    cards.push(<PropertyCard key={p.id} property={p} {...{ rows, visible, ...actions }} />);
  }
  if (!properties.length) return (
    <article className={styles.empty}>
      <Building2 size={24} />
      <h2>{tr("Add your first property")}</h2>
      <p>{tr("Start with a name and address. You can add rooms now and tenants later.")}</p>
    </article>
  );
  return (
    <>
      {!singleRental && <PortfolioMetrics properties={properties} summary={summary} />}
      {!singleRental && <ArchiveTabs active={properties.filter(p => !p.archived).length}
        archived={properties.filter(p => p.archived || groups.get(p.id).some(row => row.status === "Archived")).length}
        {...{ filters, setFilters }} />}
      {room && <button className="link" onClick={() => change({})}>{tr("Show all rooms at")} {actions.names[property]}</button>}
      {!singleRental && <div className={styles.tools}>
        <div>
          <Search size={18} />
          <input type="search" aria-label={tr("Search properties, rooms or tenants")}
            placeholder={tr("Find property, room or tenant")} value={query}
            onChange={e => change({ query: e.target.value })} />
        </div>
        <select aria-label={tr("Property")} value={property || ""}
          onChange={e => change({ property: e.target.value })}>
          <option value="">{tr("All properties")}</option>
          {properties.filter(p => archived || !p.archived).map(p => <option key={p.id} value={p.id}>{actions.names[p.id]}</option>)}
        </select>
        <select aria-label={tr("Room status")} value={status}
          onChange={e => change({ status: e.target.value,
            property: properties.some(p => p.id === property && p.archived) ? "" : property })}>
          <option value="">{tr("All active")}</option>
          {["Occupied", "Vacant", "Ending soon", "Upcoming", "Archived"].map(s => <option key={s} value={s}>{tr(s)}</option>)}
        </select>
        {(query || status || property) && <button data-practice-room={guideHidden || undefined}
          onClick={() => setFilters(filters.setup ? { setup: true } : {})}>{tr("Clear filters")}</button>}
      </div>}
      {cards.length ? cards : <article className={styles.empty}>
        <h2>{allArchived ? tr("All properties are archived") : tr("No matching properties or rooms")}</h2>
        <p>{allArchived ? tr("Choose Archived to restore a property, or add a new one.") : tr("Try a different search or room status.")}</p>
      </article>}
    </>
  );
}
