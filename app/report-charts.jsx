import { tr, locale } from "./i18n.mjs";
import { useLayoutEffect, useRef, useState } from "react";
import { scale, groupedMoney } from "./currency.mjs";
import { money as formatAmount } from "./ledger.mjs";
import { agingTotals, reportData } from "./report-data.mjs";
import styles from "./report-charts.module.css";

function Trend({ rows, currency, line = false, daily = false }) {
  const money = n => formatAmount(n, currency);
  const compact = new Intl.NumberFormat(locale(), {
    style: "currency", currency, notation: "compact", maximumSignificantDigits: 3,
    currencyDisplay: currency === "USD" ? "code" : "symbol",
  });
  const [hover, setHover] = useState(null);
  const value = (r) => line ? r.received : r.expected;
  const max = Math.max(...rows.map(value));
  const current = rows.find((r) => r.id === hover) || rows.at(-1);
  const height = (amount) => (100 * amount / max) + "%";
  const tick = Math.ceil(rows.length / 7);
  const description = (r) => line ? money(r.received) :
    tr("{{expected}} expected, {{collected}} collected", { expected: money(r.expected), collected: money(r.collected) });
  return (
    <article>
      <h2>{line ? tr("Monthly rent received") : tr("Rent expected vs. collected")} · {currency}</h2>
      <p>{daily ? tr("Cumulative rent received by day.") : line ? tr("Direct rent payments by receipt date.") :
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
                points={rows.map((r, i) => {
                  const x = (i + .5) * 100 / rows.length;
                  const step = daily && i ? x + "," + (100 - rows[i - 1].received * 100 / max) + " " : "";
                  return step + x + "," + (100 - r.received * 100 / max);
                }).join(" ")} />
            </svg>}
            {rows.map((r, i) => (
              <button key={r.id} aria-label={r.label + " " + description(r)}
                aria-pressed={current === r}
                onMouseEnter={() => setHover(r.id)} onFocus={() => setHover(r.id)}
                onClick={() => setHover(r.id)}>
                {line ? (!daily || current === r || r.received !== (rows[i - 1]?.received || 0)) &&
                  <i style={{ bottom: height(r.received) }} /> : <>
                  <b style={{ height: height(r.expected) }} />
                  <b style={{ height: height(r.collected) }} />
                </>}
                <small>{i % tick ? "" : r.shortLabel}</small>
              </button>
            ))}
          </div>
        </div>
      </>}
    </article>
  );
}

function Ranking({ currency, originals, title, hint, rows, empty, onSelect, selectedId }) {
  const max = Math.max(1, ...rows.map(row => row.amount));
  return <article>
    <h2>{title} · {currency}</h2>
    <p>{hint}</p>
    {!rows.length && <p className={styles.empty}>{empty}</p>}
    <ul>
      {rows.map(({ id, name, amount }) => <li key={id}>
        <div>{onSelect ? <button className={styles.tenant} aria-expanded={selectedId === id}
          onClick={() => onSelect(id)}>{name}</button> : name}<strong>{originals?.has(id) && <small>{originals.get(id)} · </small>}{formatAmount(amount, currency)}</strong></div>
        <div className={styles.track}><div style={{ width: amount / max * 100 + "%" }} /></div>
      </li>)}
    </ul>
  </article>;
}

function metricValue(row, key) {
  if (key !== "rate" && key !== "change") return formatAmount(row[key], row.currency);
  if (row[key] == null) return "—";
  return new Intl.NumberFormat(locale(), {
    style: "percent", maximumFractionDigits: 1, signDisplay: key === "change" ? "exceptZero" : "auto",
  }).format(row[key]);
}

export function ReportSummary({ tab, totals, currency, onSelect, history, guideCurrency, comparison, today, asOf, date, filters }) {
  const tableRef = useRef(null);
  useLayoutEffect(() => {
    const box = tableRef.current;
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
    ["overdue", tr("Overdue rent")],
    ["due", asOf === today ? tr("Rent due today") : tr("Rent due on {{date}}", { date: date(asOf) })],
    ["bills", tr("Unpaid bills")], ["outstanding", tr("Total outstanding")],
  ] : [
    ["expected", tr("Expected rent")], ["received", tr("Rent received")],
    ["rate", tr("Collection rate")],
    ["change", comparison?.monthly && filters.from.slice(0, 7) === today.slice(0, 7)
      ? tr("Receipts vs. last month") : tr("Receipts vs. previous period")],
  ];
  if (!totals.length) return null;
  if (totals.length === 1 && tab !== "Today") return (
    <div className="summary rent-summary">
      {columns.map(([key, label]) => <span key={key}>{label}
        <strong>{metricValue(totals[0], key)}</strong>
        {key === "received" && history}
      </span>)}
    </div>
  );
  const multiple = totals.length > 1;
  return <div className={styles.summary}>
    <div className={styles.toolbar}>
      {multiple && <label>{tr("Currency")}
        <select value={currency} data-practice={guideCurrency || undefined} onChange={event => onSelect(event.target.value)}>
          {totals.map(row => <option key={row.currency} value={row.currency}>{row.currency}</option>)}
        </select>
      </label>}
      {history}
    </div>
    <div className={styles.comparison} ref={tableRef}>
      <table>
        <thead><tr><th scope="col">{tr("Currency")}</th>
          {columns.map(([key, label]) => <th key={key} scope="col">{label}</th>)}
        </tr></thead>
        <tbody>
          {totals.map(row => <tr key={row.currency} data-selected={row.currency === currency}>
            <th scope="row">{multiple ? <button aria-pressed={row.currency === currency}
              onClick={() => onSelect(row.currency)}>{row.currency}</button> : row.currency}</th>
            {columns.map(([key, label]) => <td key={key} data-label={label}>
              <strong>{metricValue(row, key)}</strong>
            </td>)}
          </tr>)}
        </tbody>
      </table>
    </div>
  </div>;
}

function FinancialCharts(props) {
  const [offset, setOffset] = useState(0);
  const { rows, daily, earlier, tenants, properties } = reportData(props, offset);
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
  if (tab === "Outstanding") {
    const labels = [tr("1–7 days"), tr("8–30 days"), tr("31+ days")];
    const aging = agingTotals(balances, asOf).map((amount, id) => ({ id, name: labels[id], amount }));
    const selected = tenants.some(row => row.id === tenant) ? tenant : "";
    const charges = selected ? balances.filter(c => index[c.agreement].tenant === selected) : balances;
    return <>
      <section className={styles.charts}>
        <div className={styles.trends}>
          <Ranking currency={currency} title={tr("Outstanding by tenant")} hint={tr("Unpaid rent and bills due in the selected period through {{date}}. Select a tenant to see charges.", { date: date(asOf) })}
            rows={tenants} empty={tr("No outstanding balances.")} selectedId={selected}
            onSelect={id => setTenant(selected === id ? "" : id)} />
          <Ranking currency={currency} title={tr("Days overdue")} hint={tr("Overdue rent and bills as of {{date}}", { date: date(asOf) })}
            rows={aging} />
        </div>
      </section>
      {!!charges.length && <article className={styles.details}>
        <header>
          <h2>{selected ? tr("Unpaid charges ·") + " " + names[selected] : tr("Unpaid charges")}</h2>
          {selected && <button className="link" onClick={() => props.viewUnpaid(selected)}>
            {tr("View unpaid charges for {{name}}", { name: names[selected] })}
          </button>}
        </header>
        {props.chargeList(charges, asOf)}
      </article>}
    </>;
  }
  if (tab === "Income") return <section className={styles.charts} aria-label={tr("Report charts")}>
    <div className={styles.range}>
      <strong>{rows.length ? rows[0].label + (rows.length > 1 ? " – " + rows.at(-1).label : "") : tr("No months in range")}</strong>
      {(earlier || offset > 0) && <>
        <button disabled={!earlier} onClick={() => setOffset(offset + 12)}>{tr("Earlier")}</button>
        <button disabled={!offset} onClick={() => setOffset(offset - 12)}>{tr("Later")}</button>
      </>}
    </div>
    {!!rows.length && <div className={styles.trends}>
      <Trend currency={currency} rows={rows} />
      <Trend currency={currency} rows={daily || rows} line daily={!!daily} />
    </div>}
    <Ranking currency={currency} originals={originals} title={tr("Rent received by property")} hint={tr("Direct rent receipts for the full selected period.")}
      rows={properties} empty={tr("No rent received.")} />
  </section>;
}

export default function ReportCharts(props) {
  const { tab, asOf, date, comparison } = props;
  return <>
    <ReportSummary {...props} />
    {tab === "Income" && <details className={styles.explanation}>
      <summary>{tr("How totals are calculated")} · {tr("As of")} {date(asOf)}</summary>
      <p>{tr("Period filters receipts by payment date and charges by due date. Receipts and balances include payments through")} {date(asOf)}{tr(". Voids are excluded from all totals.")}</p>
      <p>{tr("Collection rate is the share of expected rent covered by payments and applied deposits.")}</p>
      <p>{comparison
        ? tr("Rent received is compared with {{from}} – {{to}}.", { from: date(comparison.from), to: date(comparison.to) })
        : tr("Select a date range to compare rent received.")} {tr("A dash means there is no basis for comparison.")}</p>
    </details>}
    <FinancialCharts key={props.currency} {...props} />
  </>;
}
