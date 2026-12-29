import { tr, transactionName } from "./i18n.mjs";
import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { groupedMoney } from "./currency.mjs";
import { depositKinds, signedAmount } from "./cash-flow.mjs";
import { money } from "./ledger.mjs";
import { tenantDirectory, matchesTenant } from "./tenant-directory.mjs";
import { Actions } from "./properties";
import { ArchiveTabs } from "./record-controls";
import styles from "./tenants.module.css";

function Contact({ tenant }) {
  return (
    <div className={styles.contact}>
      {tenant.phone && <a href={"tel:" + tenant.phone}>{tenant.phone}</a>}
      {tenant.email && <a href={"mailto:" + tenant.email}>{tenant.email}</a>}
      {!tenant.email && !tenant.phone && <small>{tr("No contact details")}</small>}
    </div>
  );
}

function Status({ row }) {
  const status = row.tenant.archived ? "Archived" : row.status;
  return <span className={styles.status} data-status={status}>{tr(status)}</span>;
}

function Details({ row, close, names, accounts, date, open, go, create, createLabel }) {
  const dialog = useRef(null);
  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, []);
  const { tenant, agreements, amounts } = row;
  const locations = new Map(agreements.map(a => [a.id, names[a.room]]));
  const entries = accounts.entries.filter(e => locations.has(e.agreement) && !e.voided);
  const payments = entries.filter(e => ["Rent", "Bill", "Applied", "Refund"].includes(e.kind));
  const deposits = entries.filter(e => depositKinds.includes(e.kind));
  const visit = (page, extra) => go(page, { tenant: tenant.id, ...extra });
  function recent(list) {
    return list.length ? list.slice(0, 3).map(e => (
      <div className={styles.line} key={e.id}>
        <span>{transactionName(e)} · {date(e.date)}<small>{locations.get(e.agreement)}</small></span>
        <strong>{money(signedAmount(e), e.currency)}</strong>
      </div>
    )) : <p>{tr("No transactions yet.")}</p>;
  }
  return (
    <dialog className={styles.drawer} ref={dialog} closedby="any" aria-labelledby="tenant-name" onCancel={close}>
      <header>
        <h2 id="tenant-name">{tenant.name}</h2>
        <button onClick={close} aria-label={tr("Close tenant details")}><X size={20} /></button>
      </header>
      {tenant.occupation && <p>{tenant.occupation}</p>}
      <Status row={row} />
      <Contact tenant={tenant} />
      <div className={styles.buttons}>
        <button onClick={() => { close(); open("Tenant", tenant); }}>{tr("Edit tenant")}</button>
        {!tenant.archived && <button onClick={create}>{tr(createLabel)}</button>}
      </div>
      {!agreements.length ? <p>{tr("No agreements yet.")}</p> : <>
        <div className={styles.summary}>
          <div>{tr("Due through today")}<strong>{groupedMoney(amounts, "balance")}</strong></div>
          <div>{tr("Overdue")}<strong>{groupedMoney(amounts, "overdue")}</strong></div>
          <div>{tr("Advance credit")}<strong>{groupedMoney(amounts, "credit")}</strong></div>
          <div>{tr("Deposit held")}<strong>{groupedMoney(amounts, "held")}</strong></div>
        </div>
        <h3>{tr("Agreements")}</h3>
        {agreements.map(a => (
          <div key={a.id} className={styles.line}>
            <div>
              <button className={styles.name} onClick={() => visit("Agreements", { agreement: a.id })}>
                {names[a.room]}
              </button>
              <small>{date(a.start)} – {a.end ? date(a.end) : tr("Open-ended")}</small>
              <small>{tr("Deposit held")} {money(accounts.held[a.id], a.currency)} {tr("of")} {money(a.deposit, a.currency)}</small>
            </div>
            <button onClick={() => { close(); open("Payment", {}, { agreement: a.id }); }}>{tr("Record payment")}</button>
          </div>
        ))}
        <h3>{tr("Recent payments")}</h3>
        {recent(payments)}
        <div className={styles.buttons}>
          <button onClick={() => visit("Payments")}>{tr("View charges")}</button>
          <button onClick={() => visit("Payments", { view: "history" })}>{tr("Payment history")}</button>
        </div>
        <h3>{tr("Deposit activity")}</h3>
        {recent(deposits)}
        <button onClick={() => visit("Deposits")}>{tr("View deposits")}</button>
      </>}
    </dialog>
  );
}

export default function Tenants({ db, accounts, names, today, filters, setFilters, open, go, archive, remove, date, live, assignTenant }) {
  const [selected, select] = useState(null);
  const rows = tenantDirectory(db, accounts, today);
  const visible = rows.filter(row => matchesTenant(row, filters, names));
  const detail = rows.find(row => row.tenant.id === selected);
  const createLabel = live.length ? "Create agreement" : "Set up rooms";
  const field = key => ({
    value: filters[key] || "",
    onChange: e => setFilters({ ...filters, [key]: e.target.value }),
  });
  function create(tenant) {
    select(null);
    assignTenant(tenant.id);
  }
  if (!rows.length) return <article className="empty">{tr("Add a tenant to create an agreement.")}</article>;
  return (
    <>
      <ArchiveTabs active={rows.filter(r => !r.tenant.archived).length}
        archived={rows.filter(r => r.tenant.archived).length} {...{ filters, setFilters }} />
      <div className={styles.tools}>
        <div>
          <Search size={17} />
          <input type="search" aria-label={tr("Search tenants")} placeholder={tr("Name, phone, email, property or room")} {...field("query")} />
        </div>
        <select aria-label={tr("Property")} {...field("property")}>
          <option value="">{tr("All properties")}</option>
          {db.properties.map(p => <option key={p.id} value={p.id}>{names[p.id]}</option>)}
        </select>
        <select aria-label={tr("Tenant status")} {...field("status")}>
          <option value="">{tr("All statuses")}</option>
          {["Active", "Upcoming", "Former", "No agreement", "Archived"].map(s => <option key={s} value={s}>{tr(s)}</option>)}
        </select>
        <select aria-label={tr("Balance")} {...field("balance")}>
          <option value="">{tr("All balances")}</option>
          {["Outstanding", "Overdue", "No balance"].map(s => <option key={s} value={s}>{tr(s)}</option>)}
        </select>
      </div>
      <article className={styles.directory}>
        <header>
          <h2 aria-live="polite">{tr("Contact directory ·")} {visible.length}</h2>
          {Object.values(filters).some(Boolean) && <button onClick={() => setFilters({})}>{tr("Clear filters")}</button>}
        </header>
        {!visible.length ? <p className="empty">{tr("No tenants match these filters.")}</p> :
          <div className={styles.columns}>
            <span>{tr("Tenant")}</span><span>{tr("Property / Room")}</span><span>{tr("Status")}</span><span>{tr("Due through today")}</span><span>{tr("Actions")}</span>
          </div>}
        {visible.map(row => {
          const { tenant, rooms, amounts, hasOverdue, agreements } = row;
          const view = () => select(tenant.id);
          return (
            <div key={tenant.id} className={styles.person}>
              <div>
                <button className={styles.name} onClick={view}>{tenant.name}</button>
                <Contact tenant={tenant} />
              </div>
              <div className={styles.location}>
                {rooms.length ? rooms.map(r => <div key={r.id}>{names[r.id]}</div>) : tr("No room assigned")}
              </div>
              <Status row={row} />
              <div className={styles.amount} data-label={tr("Due through today")}>
                <strong>{agreements.length ? groupedMoney(amounts, "balance") : "—"}</strong>
                {hasOverdue && <small>{tr("Overdue")} {groupedMoney(amounts, "overdue")}</small>}
              </div>
              <div className={styles.buttons}>
                <button onClick={view} aria-label={tr("View details for") + " " + tenant.name}>{tr("View")}</button>
                <Actions name={tenant.name}>
                  <button onClick={() => open("Request", {}, { tenant: tenant.id, agreement: agreements.length === 1 && !agreements[0].cancelled ? agreements[0].id : "" })}>{tr("Add request")}</button>
                  <button onClick={() => go("Requests", { tenant: tenant.id })}>{tr("Requests")}</button>
                  <button onClick={() => open("Tenant", tenant)}>{tr("Edit tenant")}</button>
                  {!tenant.archived && <button onClick={() => create(tenant)}>{tr(createLabel)}</button>}
                  {!!agreements.length && <>
                    <button onClick={() => agreements.length === 1
                      ? open("Payment", {}, { agreement: agreements[0].id }) : view()}>{tr("Record payment")}</button>
                    <button onClick={() => go("Payments", { tenant: tenant.id, view: "history" })}>{tr("Payment history")}</button>
                    <button onClick={() => go("Agreements", { tenant: tenant.id })}>{tr("Agreements")}</button>
                  </>}
                  {(tenant.archived || !["Active", "Upcoming"].includes(row.status)) &&
                    <button onClick={() => archive("tenants", tenant)}>{tenant.archived ? tr("Restore tenant") : tr("Archive tenant")}</button>}
                  {remove?.allowed("tenants", tenant.id) &&
                    <button className={styles.remove} onClick={() => remove.ask("tenants", tenant)}>{tr("Delete tenant")}</button>}
                </Actions>
              </div>
            </div>
          );
        })}
      </article>
      {detail && <Details row={detail} close={() => select(null)} create={() => create(detail.tenant)}
        {...{ names, accounts, date, open, go, createLabel }} />}
    </>
  );
}
