import { tr, locale, chargeName, percentText } from "./i18n.mjs";
import { useLayoutEffect, useRef, useState } from "react";
import { scale, groupedMoney } from "./currency.mjs";
import { money as formatAmount } from "./ledger.mjs";
import { reportData } from "./report-data.mjs";
import { occupancy } from "./room-status.mjs";
import styles from "./report-charts.module.css";

function Trend({ rows, currency, line = false }) {
  const money = n => formatAmount(n, currency);
  const compact = new Intl.NumberFormat(locale(), {
    style: "currency", currency, notation: "compact", maximumSignificantDigits: 3,
  });
  const [hover, setHover] = useState(null);
  const value = (r) => line ? r.received : r.expected;
  const max = Math.max(...rows.map(value));
  const current = rows.find((r) => r.id === hover) || rows.at(-1);
  const height = (amount) => (100 * amount / max) + "%";
  const description = (r) => line ? money(r.received) :
    tr("{{expected}} expected, {{collected}} collected", { expected: money(r.expected), collected: money(r.collected) });
  return (
    <article>
      <h2>{line ? tr("Monthly rent received") : tr("Rent expected vs. collected")} · {currency}</h2>
      <p>{line ? tr("Direct rent payments by receipt date.") :
        tr("By due month, including advance payments and applied deposits.")}</p>
      {!max ? <p className={styles.empty}>{tr(line ? "No rent received in these months." : "No rent due in these months.")}</p> : <>
        <div className={styles.readout}>
          <strong>{current.label}</strong>
          {line ? money(current.received) : <>
            <span className={styles.secondary}>{tr("Expected")} {money(current.expected)}</span>
            <span>{tr("Rent covered")} {money(current.collected)}</span>
          </>}
        </div>
        <div className={styles.plot} onMouseLeave={() => setHover(null)}>
          <div className={styles.axis}>
            {[1, 0.5, 0].map((v) => <div key={v}>{compact.format(Math.round(max * v) / scale(currency))}</div>)}
          </div>
          <div className={styles.columns}>
            {line && <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
              <polyline fill="none" stroke="var(--green)" strokeWidth="2.5" vectorEffect="non-scaling-stroke"
                points={rows.map((r, i) => [(i + .5) * 100 / rows.length, 100 - r.received * 100 / max].join(",")).join(" ")} />
            </svg>}
            {rows.map((r, i) => (
              <button key={r.id} aria-label={r.label + " " + description(r)}
                aria-pressed={current === r}
                onMouseEnter={() => setHover(r.id)} onFocus={() => setHover(r.id)}
                onClick={() => setHover(r.id)}>
                {line ? <i style={{ bottom: height(r.received) }} /> : <>
                  <b style={{ height: height(r.expected) }} />
                  <b style={{ height: height(r.collected) }} />
                </>}
                <small>{rows.length > 7 && i % 2 ? "" : r.shortLabel}</small>
              </button>
            ))}
          </div>
        </div>
      </>}
    </article>
  );
}

function Ranking({ currency, originals, title, hint, rows, empty, onSelect, selectedId }) {
  return <article>
    <h2>{title} · {currency}</h2>
    <p>{hint}</p>
    {!rows.length && <p className={styles.empty}>{empty}</p>}
    <ul>
      {rows.map(({ id, name, amount }) => <li key={id}>
        <div>{onSelect ? <button className={styles.tenant} aria-expanded={selectedId === id}
          onClick={() => onSelect(id)}>{name}</button> : name}<strong>{originals?.has(id) && <small>{originals.get(id)} · </small>}{formatAmount(amount, currency)}</strong></div>
        <div className={styles.track}><div style={{ width: amount / (rows[0].amount || 1) * 100 + "%" }} /></div>
      </li>)}
    </ul>
  </article>;
}

function ReportSummary({ tab, totals, currency, onSelect, history }) {
  const comparison = useRef(null);
  useLayoutEffect(() => {
    const box = comparison.current;
    if (!box || box.scrollHeight <= box.clientHeight) return;
    const selected = box.querySelector('tr[data-selected="true"]');
    if (!selected) return;
    const bounds = box.getBoundingClientRect();
    const row = selected.getBoundingClientRect();
    const top = bounds.top + box.querySelector("thead").offsetHeight;
    if (row.top < top) box.scrollTop += row.top - top;
    else if (row.bottom > bounds.bottom) box.scrollTop += row.bottom - bounds.bottom;
  }, [currency, totals.length]);
  const columns = tab === "Today" ? [
    ["prepaid", tr("Prepaid rent")], ["credit", tr("Unallocated credit")], ["held", tr("Deposit held")],
  ] : tab === "Outstanding" ? [
    ["rent", tr("Unpaid rent")], ["bills", tr("Unpaid bills")],
  ] : [
    ["received", tr("Rent received")], ["rent", tr("Rent due & overdue")],
    ["bills", tr("Bills due & unpaid")], ["expected", tr("Expected rent")],
    ["covered", tr("Rent covered")],
  ];
  if (!totals.length) return null;
  if (totals.length === 1 && tab === "Overview") return (
    <div className="summary rent-summary">
      {columns.map(([key, label]) => <span key={key}>{label}
        <strong>{formatAmount(totals[0][key], currency)}</strong>
        {key === "received" && history}
      </span>)}
    </div>
  );
  const multiple = totals.length > 1;
  return <div className={styles.summary}>
    <div className={styles.toolbar}>
      {multiple && <label>{tr("Currency")}
        <select value={currency} onChange={event => onSelect(event.target.value)}>
          {totals.map(row => <option key={row.currency}>{row.currency}</option>)}
        </select>
      </label>}
      {history}
    </div>
    <div className={styles.comparison} ref={comparison}>
      <table>
        <thead><tr><th scope="col">{tr("Currency")}</th>
          {columns.map(([key, label]) => <th key={key} scope="col">{label}</th>)}
        </tr></thead>
        <tbody>
          {totals.map(row => <tr key={row.currency} data-selected={row.currency === currency}>
            <th scope="row">{multiple ? <button aria-pressed={row.currency === currency}
              onClick={() => onSelect(row.currency)}>{row.currency}</button> : row.currency}</th>
            {columns.map(([key, label]) => <td key={key} data-label={label}>
              <strong>{formatAmount(row[key], row.currency)}</strong>
            </td>)}
          </tr>)}
        </tbody>
      </table>
    </div>
  </div>;
}

function FinancialCharts(props) {
  const [offset, setOffset] = useState(0);
  const { rows, earlier, tenants, properties } = reportData(props, offset);
  const { tab, balances, index, names, date, asOf, currency } = props;
  const originals = new Map();
  for (const e of props.receipts) {
    if (!e.original || e.original.currency === currency || e.voided || e.kind !== "Rent") continue;
    const id = index[index[e.agreement].room].property;
    if (!originals.has(id)) originals.set(id, []);
    originals.get(id).push(e.original);
  }
  for (const [id, items] of originals) originals.set(id, groupedMoney(items));
  const [tenant, setTenant] = useState("");
  if (tab === "Outstanding") return (
    <section className={styles.charts}>
      <Ranking currency={currency} title={tr("Outstanding by tenant")} hint={tr("Unpaid rent and bills due in the selected period through {{date}}. Select a tenant to see charges.", { date: date(asOf) })}
        rows={tenants} empty={tr("No outstanding balances.")} selectedId={tenant}
        onSelect={id => setTenant(tenant === id ? "" : id)} />
      {tenant && <article className={styles.details}>
        <h2>{tr("Unpaid charges ·")} {names[tenant]}</h2>
        {balances.filter(c => index[c.agreement].tenant === tenant).map(c =>
          <div className="row" key={c.id}>
            <span>{chargeName(c)} · {names[index[c.agreement].room]}<small>{tr("Due")} {date(c.due)}</small></span>
            <strong>{c.original && c.original.currency !== currency && formatAmount(c.original.left, c.original.currency) + " · "}{formatAmount(c.left, currency)}</strong>
          </div>)}
        <button className="link" onClick={() => props.viewUnpaid(tenant)}>
          {tr("View unpaid charges for {{name}}", { name: names[tenant] })}
        </button>
      </article>}
    </section>
  );
  if (tab === "Overview") return <section className={styles.charts} aria-label={tr("Report charts")}>
    <div className={styles.range}>
      <strong>{rows.length ? rows[0].label + (rows.length > 1 ? " – " + rows.at(-1).label : "") : tr("No months in range")}</strong>
      {(earlier || offset > 0) && <>
        <button disabled={!earlier} onClick={() => setOffset(offset + 12)}>{tr("Earlier")}</button>
        <button disabled={!offset} onClick={() => setOffset(offset - 12)}>{tr("Later")}</button>
      </>}
    </div>
    {!!rows.length && <div className={styles.trends}>
      <Trend currency={currency} rows={rows} />
      <Trend currency={currency} rows={rows} line />
    </div>}
    <Ranking currency={currency} originals={originals} title={tr("Rent received by property")} hint={tr("Direct rent receipts for the full selected period.")}
      rows={properties} empty={tr("No rent received.")} />
  </section>;
}

export default function ReportCharts(props) {
  const { inventory, selected, filters, tab, currency } = props;
  if (tab !== "Today") return <>
    <ReportSummary {...props} />
    <FinancialCharts key={currency} {...props} />
  </>;
  const rooms = inventory.filter(({ room: r }) =>
    (!filters.property || r.property === filters.property) &&
    (!filters.room || r.id === filters.room) &&
    (!(filters.tenant || filters.agreement) || selected.some((a) => a.room === r.id)));
  const { occupied, vacant, upcoming, percent, total } = occupancy(rooms);
  return <section className={styles.charts}>
    <div className={styles.breakdown}>
      <article>
        {props.totals.length ? <>
          <ReportSummary {...props} />
          <p>{tr("Prepaid rent covers charges due after today. Unallocated credit has not been applied to any charge.")}</p>
        </> : <p className={styles.empty}>{tr("No prepaid rent, unallocated credit or deposits held.")}</p>}
      </article>
      <article>
        <h2>{tr("Room occupancy")}</h2>
        <p>{tr("Today, across matching active rooms.")}</p>
        {total ? <>
          <div className={styles.ring} style={{ "--share": percent + "%" }}>
            <strong>{percentText(percent)}</strong>
          </div>
          <div className={styles.legend}>
            <span>{occupied} {tr("occupied")}</span>
            <span className={styles.secondary}>{vacant} {tr("vacant")}{upcoming ? " · " + upcoming + " " + tr("upcoming") : ""}</span>
          </div>
        </> : <p className={styles.empty}>{tr("No active rooms.")}</p>}
      </article>
    </div>
  </section>;
}
