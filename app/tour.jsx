import { useState } from "react";
import { Check, ChevronLeft, ChevronRight, X } from "lucide-react";
import { tr } from "./i18n.mjs";
import ManagerGuide from "./manager-guide";

// Back reviews the instructions without replaying a save or rolling back data.
const lessons = [
  ["Properties", "Add property", "Multiple rooms", "Save"],
  ["Properties", "+ Add room", "Save"],
  ["Properties", "Rent out"],
  ["Tenant", "+ Create new tenant", "Rental terms", "Utilities and bills", "Review", "Confirm"],
  ["Agreements", "Record rent", "Save"],
  ["Dashboard", "Income & expenses", "Rent received", "Payment history"],
  ["Income & expenses", "Payment history", "Details"],
  ["Dashboard", "Overdue rent", "Record", "Save"],
  ["Settings", "Shared access", "Managers of my portfolio"],
];

export function TourBar({ step, review, setReview, skip, end, children }) {
  const current = review?.step || step;
  const total = review?.resume || step;
  const next = review && current + 1 < total;
  return (
    <section className="tour-bar" aria-label={tr("Guided demo")}>
      <div className="tour-actions">
        <strong>{tr("Step {{step}} of {{total}}", { step: current, total: 10 })}</strong>
        {current > 1 && (
          <button onClick={() => setReview({ step: current - 1, resume: total })}>
            <ChevronLeft size={16} />{tr("Back")}
          </button>
        )}
        {review ? (
          <button onClick={() => setReview(next ? { ...review, step: current + 1 } : null)}>
            {tr(next ? "Continue" : "Resume tour")}<ChevronRight size={16} />
          </button>
        ) : skip && <button onClick={skip}>{tr("Skip step")}</button>}
        <button onClick={end}>{tr("End tour")}<X size={16} /></button>
      </div>
      <progress value={current} max="10" aria-label={tr("Guided demo")} />
      {review ? (
        <p className="tour-note" role="status">
          {tr("Review")} · {lessons[current - 1].map(label => tr(label)).join(" → ")}
        </p>
      ) : children}
    </section>
  );
}

// This exercise is deliberately independent of SharedAccess and its cloud client.
export function PracticeInvitation({ finish }) {
  const [email, setEmail] = useState("manager@example.com");
  const [confirming, setConfirming] = useState(false);
  return (
    <article className="practice-invitation">
      <header><h2>{tr("Shared access")}</h2></header>
      <div className="access-section">
        <h3>{tr("Managers of my portfolio")}</h3>
        <p className="demo-tip">{tr("Practice only. No email will be sent or access granted.")}</p>
        <details>
          <summary>{tr("How to add a manager")}</summary>
          <ManagerGuide />
        </details>
        {confirming ? (
          <div role="status">
            <p>{tr("Allow {{email}} to view, export and edit your entire portfolio once they accept?", { email })}</p>
            <button onClick={() => setConfirming(false)}>{tr("Edit")}</button>
            <button className="primary" onClick={finish}>{tr("Confirm")}</button>
          </div>
        ) : (
          <form onSubmit={event => { event.preventDefault(); setConfirming(true); }}>
            <label>{tr("Manager email")}
              <input type="email" autoComplete="off" required maxLength={320} value={email}
                onChange={event => setEmail(event.target.value)} />
            </label>
            <button className="primary" data-practice="true">{tr("Send invitation email")}</button>
          </form>
        )}
      </div>
    </article>
  );
}
