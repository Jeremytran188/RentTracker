import { Building2, Check, ChevronRight, CirclePlay, ScrollText } from "lucide-react";
import { tr } from "./i18n.mjs";

function Street() {
  return (
    <svg className="welcome-street" aria-hidden="true" viewBox="0 0 360 170" fill="none">
      <circle cx="260" cy="68" r="49" fill="#ffdc92" />
      <path fill="#b6e6d8" d="M0 170Q40 76 132 125T270 105Q319 71 360 121V170Z" />
      <path fill="#62bba5" d="M40 170V94H93V58H133V170M266 170V80H324V170" />
      <path fill="#fff" d="M106 170V42H209V170" />
      <path fill="#147969" d="M209 42H237V170H209ZM99 34H241V44H99Z" />
      {[60, 94, 128].map(y => <path key={y} transform={`translate(121 ${y})`}
        fill="#204b4b" d="M0 0H16V21H0ZM28 0H44V21H28ZM56 0H72V21H56Z" />)}
      <path fill="#fff5db" d="M178 170V116L229 76L280 116V170Z" />
      <path fill="#123e40" d="M165 118L229 66L293 118H277L229 80L181 118ZM218 131H240V170H218Z" />
      <path fill="#25867a" d="M190 131H206V151H190ZM252 131H268V151H252Z" />
      {[72,310].map(x => <g key={x} transform={`translate(${x} 123)`}>
        <ellipse rx="21" ry="34" fill="#188574" />
        <path d="M0 47V-12M0 14L-10 4M0 2L9 -7" stroke="#103f40" strokeWidth="3" />
      </g>)}
    </svg>
  );
}

export function Welcome({ go, startDemo }) {
  return (
    <article className="welcome">
      <div className="welcome-intro">
        <div>
          <h2>{tr("Welcome to Rent Tracker")}</h2>
          <p>{tr("Manage properties, track rent and bills, and see your income at a glance.")}</p>
        </div>
        <Street />
      </div>
      <div className="welcome-options">
        <button className="primary" onClick={() => go("Properties", { setup: true })}>
          <ScrollText />
          <span>
            <strong>{tr("Set up my first rental")}</strong>
            <small>{tr("Recommended")}</small>
            {tr("Add a property, tenant and rental agreement.")}
          </span>
          <ChevronRight />
        </button>
        <button onClick={() => go("Properties")}>
          <Building2 />
          <span>
            <strong>{tr("Add vacant properties")}</strong>
            {tr("Add rooms now and tenants later.")}
          </span>
          <ChevronRight />
        </button>
        <button onClick={startDemo}>
          <CirclePlay />
          <span>
            <strong>{tr("Explore with demo data")}</strong>
            {tr("Practice with temporary data. Your records stay unchanged.")}
          </span>
          <ChevronRight />
        </button>
      </div>
    </article>
  );
}

export function SetupProgress({ step, hint, children }) {
  const labels = ["Add your first property", "Add a room or unit", "Add a tenant and agreement", "Move-in payments"];
  return (
    <article className="setup-progress">
      <h2>{tr("Set up your first rental")}</h2>
      <ol className="setup-steps">
        {labels.map((label, i) => (
          <li key={label} aria-current={i === step ? "step" : undefined}>
            <span>{i < step ? <Check size={16} aria-label={tr("Completed")} /> : i + 1}</span>
            {tr(label)}
          </li>
        ))}
      </ol>
      <p>{tr(hint)}</p>
      {children}
    </article>
  );
}
