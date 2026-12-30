import { tr, locale, calendarRange } from "./i18n.mjs";
import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { digits, scale } from "./currency.mjs";
import { money as formatAmount } from "./ledger.mjs";
import { reportData } from "./report-data.mjs";
import { cashFlow } from "./cash-flow.mjs";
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

function Ranking({ currency, title, hint, rows }) {
  const max = Math.max(1, ...rows.map(row => row.amount));
  return <article>
    <h2>{title} · {currency}</h2>
    <p>{hint}</p>
    <ul>
      {rows.map(({ id, name, amount }) => <li key={id}>
        <div>{name}<strong>{formatAmount(amount, currency)}</strong></div>
        <div className={styles.track}><div style={{ width: amount / max * 100 + "%" }} /></div>
      </li>)}
    </ul>
  </article>;
}

function FlowTable({ title, hint, rows, currency, label, originals }) {
  const columns = [["rent", tr("Rent received")], ...(rows.some(row => row.other) ? [["other", tr("Other income")]] : []),
    ["deposits", tr("Deposits kept")], ["expenses", tr("Expenses you paid")], ["bills", tr("Bills received")], ["net", tr("Net cash flow")]];
  return <article>
    <h2>{title} · {currency}</h2>
    <p>{hint}</p>
    {!rows.length ? <p className={styles.empty}>{tr("No income or expenses in this period.")}</p> :
      <div className={styles.summary + " " + styles.flow}><div className={styles.comparison}>
        <table>
          <thead><tr><th scope="col">{label}</th>{columns.map(([key, text]) => <th key={key} scope="col">{text}</th>)}</tr></thead>
          <tbody>{rows.map(row => <tr key={row.id}>
            <th scope="row">{row.name || row.label}</th>
            {columns.map(([key, text]) => <td key={key} data-label={text}>
              <strong data-negative={row[key] < 0 || undefined}>{formatAmount(row[key], currency)}</strong>
              {key === "net" && originals?.has(row.id) && <small>{originals.get(row.id)}</small>}
            </td>)}
          </tr>)}</tbody>
        </table>
      </div></div>}
  </article>;
}

const percent = (value, signDisplay = "auto") =>
  new Intl.NumberFormat(locale(), { style: "percent", maximumFractionDigits: 1, signDisplay }).format(value);

// For amounts whose currency is already named beside them.
function plainAmount(n, currency, signDisplay = "auto") {
  const places = digits(currency);
  return new Intl.NumberFormat(locale(), { minimumFractionDigits: places, maximumFractionDigits: places, signDisplay })
    .format(n / scale(currency));
}

// Amounts in different currencies can't be added, so each card shows one result and selects it for the whole tab.
function CurrencyCards({ totals, currency, onSelect, guideCurrency }) {
  return <div className={styles.cards} role="group" aria-label={tr("Currency")}>
    {totals.map(row => <button key={row.currency} aria-pressed={row.currency === currency}
      data-practice={row.currency === guideCurrency || undefined} onClick={() => onSelect(row.currency)}>
      <strong>{row.currency}</strong>
      <span>{tr("Net cash flow")}</span>
      <strong data-negative={row.net < 0 || undefined}>{plainAmount(row.net, row.currency)}</strong>
      <span data-owed={row.unpaid > 0 || undefined}>
        {row.unpaid > 0 ? tr("Unpaid rent") + " " + plainAmount(row.unpaid, row.currency) : tr("No unpaid rent")}
      </span>
    </button>)}
  </div>;
}

function CurrencySource({ sources, currency }) {
  // Keep the line short for a large portfolio.
  const shown = sources.length > 5 ? sources.slice(0, 4) : sources;
  const more = sources.length - shown.length;
  const values = { currency, names: shown.join(", ") };
  return <p className={styles.source}>{more
    ? tr("Properties in {{currency}}: {{names}} and {{more}} more", { ...values, more })
    : tr("Properties in {{currency}}: {{names}}", values)}</p>;
}

// Income and rent collection each read as a sum. The currency code appears once in each heading.
function Statement({ total, history, expenseList, overdueRent, unpaidBills, comparison, comparable, date }) {
  const { currency, change } = total;
  const line = (label, value, link, mark, sign) => <div>
    <dt>{label}{link}</dt>
    <dd data-empty={!value || undefined} {...mark}>{plainAmount(value, currency, sign)}</dd>
  </div>;
  const owed = unpaidBills.count > 0 && <button className={styles.unpaid} onClick={unpaidBills.view}>
    <span>{unpaidBills.left == null ? tr("view unpaid bills", { count: unpaidBills.count })
      : tr("view unpaid bills worth", { count: unpaidBills.count, amount: plainAmount(unpaidBills.left, currency) })}</span>
    <ChevronRight size={15} />
  </button>;
  const range = comparable && comparison && calendarRange(comparison.from, comparison.to);
  const notes = [
    total.received !== total.covered &&
      tr("Rent received is by payment date. Rent covered is by due date, so the two can differ."),
    total.later > 0 && tr("Upcoming: {{amount}} due by {{date}}", { amount: formatAmount(total.later, currency), date: date(total.laterDue) }),
    range && (change == null ? tr("No rent received {{range}}", { range })
      : tr("Rent received vs. {{range}}: {{change}}", { range, change: percent(change, "exceptZero") })),
  ].filter(Boolean);
  return <div className={styles.statement}>
    <article>
      <header><h2>{tr("Income & expenses")}</h2><span>{currency}</span></header>
      <dl>
        {line(tr("Rent received"), total.received, history)}
        {total.other !== 0 && line(tr("Other income"), total.other)}
        {line(tr("Deposits kept"), total.kept)}
        {line(tr("Expenses you paid"), 0 - total.spent, expenseList)}
        {line(tr("Bills received"), total.billsReceived, owed, null, "exceptZero")}
        {line(tr("Net cash flow"), total.net, null, { "data-negative": total.net < 0 || undefined })}
      </dl>
    </article>
    <article>
      <header><h2>{tr("Rent collection")}</h2><span>{currency}</span></header>
      <dl>
        {line(total.later ? tr("Rent due so far") : tr("Rent due"), total.expected)}
        {line(tr("Rent covered"), total.covered)}
        {line(tr("Unpaid rent"), total.unpaid, overdueRent, { "data-owed": total.unpaid > 0 || undefined })}
      </dl>
      {total.rate != null && <div className={styles.rate}>
        {/* Never round up to 100% while some rent is unpaid. */}
        <span>{tr("Collection rate")}</span><strong>{percent(total.unpaid > 0 ? Math.min(total.rate, .999) : total.rate)}</strong>
        <div className={styles.track} aria-hidden="true"><div style={{ width: total.rate * 100 + "%" }} /></div>
      </div>}
      {notes.map(note => <p key={note}>{note}</p>)}
    </article>
  </div>;
}

export function ReportSummary({ totals }) {
  const columns = [["prepaid", tr("Prepaid rent")], ["credit", tr("Advance credit")], ["held", tr("Deposit held")]];
  return <div className={styles.summary}>
    <div className={styles.comparison}>
      <table>
        <thead><tr><th scope="col">{tr("Currency")}</th>
          {columns.map(([key, label]) => <th key={key} scope="col">{label}</th>)}
        </tr></thead>
        <tbody>
          {totals.map(row => <tr key={row.currency}>
            <th scope="row">{row.currency}</th>
            {columns.map(([key, label]) => <td key={key} data-label={label}>
              <strong>{formatAmount(row[key], row.currency)}</strong>
            </td>)}
          </tr>)}
        </tbody>
      </table>
    </div>
  </div>;
}

function IncomeCharts(props) {
  const { index, currency } = props;
  const [view, setView] = useState({});
  // Months differ by currency, so each currency starts from its latest months.
  const { offset = 0 } = view.currency === currency ? view : {};
  const setOffset = offset => setView({ currency, offset });
  const { rows, daily, earlier, properties, categories } = reportData(props, offset);
  // Converted reports also show each property's result in its own currency.
  const converted = rows => rows.filter(e => e.original && e.original.currency !== currency).map(e => e.original);
  const originals = new Map(Array.from(
    cashFlow(converted(props.receipts), converted(props.expenses), e => e.property || index[index[e.agreement].room].property),
    ([id, { net }]) => [id, formatAmount(net, index[id].currency)]));
  return <section className={styles.charts} aria-label={tr("Report charts")}>
    <div className={styles.range}>
      <strong>{rows.length ? rows[0].label + (rows.length > 1 ? " – " + rows.at(-1).label : "") : tr("No months in range")}</strong>
      {(earlier || offset > 0) && <div className={styles.actions}>
        <button disabled={!earlier} onClick={() => setOffset(offset + 12)}>{tr("Earlier")}</button>
        <button disabled={!offset} onClick={() => setOffset(offset - 12)}>{tr("Later")}</button>
      </div>}
    </div>
    {!!rows.length && <div className={styles.trends} key={currency}>
      <Trend currency={currency} rows={rows} />
      <Trend currency={currency} rows={daily || rows} line daily={!!daily} />
    </div>}
    <div className={styles.trends + " " + styles.tables}>
      <FlowTable currency={currency} rows={properties} originals={originals} label={tr("Property")}
        title={tr("By property")} hint={tr("Totals for the full selected period.")} />
      {rows.length > 1 && <FlowTable currency={currency} rows={rows.toReversed()} label={tr("Month")}
        title={tr("By month")} hint={tr("Receipts and expenses by payment date.")} />}
      {!!categories.length && <Ranking currency={currency} title={tr("Expenses by category")}
        hint={tr("Totals for the full selected period.")} rows={categories} />}
    </div>
  </section>;
}

export default function ReportCharts(props) {
  const { totals, currency, asOf, date, comparison, hint, notices = [] } = props;
  const total = totals.find(row => row.currency === currency);
  return <>
    {hint}
    {totals.length > 1 && <>
      <CurrencyCards {...props} />
      <CurrencySource {...props} />
    </>}
    {total && <Statement {...props} total={total} />}
    {notices.map((notice, i) => <p key={i} className="hint">{notice}</p>)}
    <details className={styles.explanation}>
      <summary>{tr("How totals are calculated")} · {tr("As of")} {date(asOf)}</summary>
      <p>{tr("Period filters receipts by payment date and charges by due date. Receipts and balances include payments through")} {date(asOf)}{tr(". Voids are excluded from all totals.")}</p>
      <p>{tr("Net cash flow is rent, bills and deposits you kept, minus expenses you paid. Deposits you still hold or returned are not included.")}</p>
      <p>{tr("Tenants’ bill payments count when you receive them, which can be a later month than the expense. If a bill has no provider invoice, they count as other income.")}</p>
      <p>{tr("Collection rate is the share of expected rent covered by payments and applied deposits.")}</p>
      <p>{comparison
        ? tr("Rent received is compared with {{from}} – {{to}}.", { from: date(comparison.from), to: date(comparison.to) })
        : tr("Select a date range to compare rent received.")}</p>
    </details>
    <IncomeCharts {...props} />
  </>;
}
