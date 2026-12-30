import { Building2, Check, ChevronRight, CirclePlay, ScrollText } from "lucide-react";
import { tr } from "./i18n.mjs";
import { tagline } from "./branding.mjs";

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
          <h2>{tr("Welcome to RentTracker")}</h2>
          <p>{tr(tagline)}</p>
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

const rentalSteps = ["Property", "Room", "Agreement", "Payments"];

export function SetupSteps({ step, title, labels = rentalSteps }) {
  const count = tr("Step {{step}} of {{total}}", { step: step + 1, total: labels.length });
  return (
    <div className="setup-track">
      {title && <div className="setup-heading">
        <h2>{title}</h2>
        <span>{count}</span>
      </div>}
      <ol className="setup-steps" aria-label={count}>
        {labels.map((label, i) => (
          <li key={label} aria-current={i === step ? "step" : undefined} data-complete={i < step || undefined}>
            <span>{i < step ? <Check size={15} strokeWidth={3} role="img" aria-label={tr("Completed")} /> : i + 1}</span>
            {tr(label)}
          </li>
        ))}
      </ol>
    </div>
  );
}

// Sits right under the row of a button with data-tip, which draws the arrow between them.
export function ButtonTip({ id, children, action, next }) {
  return <div className="button-tip">
    <span id={id}>{children}</span>
    {action && <button onClick={next}>{tr(action)}</button>}
  </div>;
}

export function SetupProgress({ step, hint, resume, archived = [], restore, children }) {
  const tasks = ["Add a property", "Add a room or unit", "Add a tenant and agreement"];
  const hints = [
    archived.length ? "Restore an archived property or add a new one to start renting."
      : "Start with the house, apartment, or building you rent out. You can add tenants later.",
    "Choose a property and add the room or unit you want to rent out.",
    "Choose a vacant unit to set the rent and move-in date.",
    "Record only payments you’ve received.",
  ];
  return (
    <article className="setup-progress">
      <SetupSteps step={step} title={resume
        ? tr("Continue setting up your rental") : tr("Set up your first rental")} />
      <div className="setup-body">
        <div>
          {step !== 3 && <strong>{tr(tasks[step])}</strong>}
          <p>{hint || tr(hints[step])}</p>
        </div>
        {children}
      </div>
      {archived.length > 0 && <details className="setup-archived">
        <summary>{tr("View archived properties")}</summary>
        {archived.map(property => <div key={property.id}>
          <div><strong>{property.name}</strong><small>{property.address}</small></div>
          <button onClick={() => restore(property)}>{tr("Restore property")}</button>
        </div>)}
      </details>}
    </article>
  );
}
